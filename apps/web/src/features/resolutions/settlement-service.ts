// SPDX-License-Identifier: AGPL-3.0-only
import {
  allocateMoney,
  convertWithRates,
  createExchangeRate,
  createMoney,
  err,
  isZeroMoney,
  multiplyMoney,
  ok,
  parseCurrencyCode,
  payOffDebts,
  roundMoney,
  sumMoney,
  type CurrencyCode,
  type Decimal,
  type ExchangeRate,
  type IsoDate,
  type Money,
  type PersonalDebt,
  type Result,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import {
  getHouseholdCoverage,
  toCoverageOwners,
  type CoverageDependencies,
  type HouseholdCoverage,
} from "../insurance-coverage/coverage-service";
import { listFrozenInstitutions, type FrozenInstitution } from "../insurance-coverage/frozen-money";
import { type ResolutionRepository } from "./resolution-repository";
import { type SettleInstitutionInput } from "./resolution-schemas";
import {
  type NewSettlement,
  type SettledShare,
  type Settlement,
  type SettlementRepository,
} from "./settlement-repository";

/** What Tego proposes for one person, before the household checks it. */
export type ProposedShare = SettledShare & {
  /** The person's debts there in this currency, the most that can be netted; `undefined` without a rate. */
  readonly debt: Money | undefined;
};

export type SettlementProposal = {
  readonly institutionId: string;
  readonly name: string;
  readonly resolutionDate: IsoDate;
  /** The products that would close, not counting debts. */
  readonly positionIds: readonly string[];
  readonly shares: readonly ProposedShare[];
  readonly rules: NewSettlement["rules"];
};

/** A person's part of an account, from 0 to 1. */
type MemberPart = { readonly householdMemberId: string; readonly name: string; readonly fraction: Decimal };

type PreparedSettlement = {
  readonly proposal: SettlementProposal;
  readonly debtPositionIds: readonly string[];
  readonly debtsByMember: ReadonlyMap<string, readonly PersonalDebt[]>;
  readonly rates: readonly ExchangeRate[];
};

/** Names of what a settlement opens, in the person's language. */
export type SettlementLabels = {
  readonly accountName: string;
  readonly insuredClaim: string;
  readonly uncoveredClaim: string;
};

/**
 * The split Tego proposes for a failed institution, per person and currency (ADR-0028 §4), from an evaluated
 * coverage. It changes nothing: the household checks it against the authority's figures and confirms.
 */
export async function getSettlementProposal(
  context: TenantContext,
  coverage: HouseholdCoverage,
  institutionId: string,
  dependencies: Pick<CoverageDependencies, "owners">,
): Promise<Result<SettlementProposal, AppError>> {
  const prepared = await prepareSettlement(context, coverage, institutionId, dependencies);
  return prepared.ok ? ok(prepared.value.proposal) : prepared;
}

/**
 * Confirms how a failure split the household's money: closes its products there, lowers its debts by what was
 * netted, and opens each person's claims. It only happens when the household asks for it.
 */
export async function settleInstitution(
  context: TenantContext,
  input: SettleInstitutionInput,
  dependencies: CoverageDependencies & {
    readonly settlements: SettlementRepository;
    readonly getLabels: (institutionName: string) => SettlementLabels;
  },
): Promise<Result<{ readonly settlementId: string }, AppError>> {
  const { settlements } = dependencies;
  const existing = await settlements.listSettlements(context.tenantId);
  if (existing.some(({ institutionId }) => institutionId === input.institutionId)) {
    return err({ code: "already_settled" });
  }
  const coverage = await getHouseholdCoverage(context, dependencies);
  if (!coverage.ok) return coverage;
  const prepared = await prepareSettlement(context, coverage.value, input.institutionId, dependencies);
  if (!prepared.ok) return prepared;
  const { proposal, debtPositionIds, debtsByMember, rates } = prepared.value;

  const toKey = (share: { readonly householdMemberId: string; readonly currency: string }): string =>
    `${share.householdMemberId}/${share.currency}`;
  if (
    !hasSameElements(input.positionIds, proposal.positionIds) ||
    !hasSameElements(input.shares.map(toKey), proposal.shares.map(toKey))
  ) {
    return err({ code: "settlement_outdated" });
  }
  const shares = input.shares.map(({ householdMemberId, currency, insured, netted, claim }) => {
    const toMoney = (amount: string): Money => roundMoney(createMoney(amount, currency));
    return {
      householdMemberId,
      currency,
      insured: toMoney(insured),
      netted: toMoney(netted),
      claim: toMoney(claim),
    };
  });

  const debtsLeft = new Map(debtsByMember);
  for (const { householdMemberId, netted } of shares) {
    if (isZeroMoney(netted)) continue;
    const left = payOffDebts({ debts: debtsLeft.get(householdMemberId) ?? [], netted, rates });
    if (!left.ok) return err({ code: left.error.code });
    debtsLeft.set(householdMemberId, left.value);
  }
  // A debt nobody's deposits paid stays as it is.
  const changedDebtIds = new Set(
    [...debtsByMember].flatMap(([memberId, debts]) =>
      debts.flatMap(({ debtId, amount }, index) =>
        debtsLeft.get(memberId)?.[index]?.amount.amount.equals(amount.amount) === true ? [] : [debtId],
      ),
    ),
  );

  const labels = dependencies.getLabels(proposal.name);
  const memberIds = new Set([
    ...shares.map(({ householdMemberId }) => householdMemberId),
    ...debtsLeft.keys(),
  ]);
  const openings = [...memberIds].map((householdMemberId) => ({
    householdMemberId,
    accountName: labels.accountName,
    claims: shares
      .filter((share) => share.householdMemberId === householdMemberId)
      .flatMap(({ currency, insured, claim }) => [
        ...(isZeroMoney(insured)
          ? []
          : [{ kind: "insured" as const, name: labels.insuredClaim, value: insured }]),
        // Worth nothing until the household estimates what it will recover.
        ...(isZeroMoney(claim)
          ? []
          : [{ kind: "uncovered" as const, name: labels.uncoveredClaim, value: createMoney("0", currency) }]),
      ]),
    debts: (debtsLeft.get(householdMemberId) ?? [])
      .filter(({ debtId, amount }) => changedDebtIds.has(debtId) && !isZeroMoney(amount))
      .map(({ debtId, amount, overdue }) => ({
        fromPositionId: debtId,
        amount: roundMoney(amount),
        overdue: roundMoney(overdue),
      })),
  }));

  const settled = await settlements.settle(context.tenantId, {
    institutionId: input.institutionId,
    resolutionDate: proposal.resolutionDate,
    rules: proposal.rules,
    shares,
    closingPositionIds: [
      ...proposal.positionIds,
      ...debtPositionIds.filter((positionId) => changedDebtIds.has(positionId)),
    ],
    openings: openings.filter(({ claims, debts }) => claims.length + debts.length > 0),
    confirmedBy: context.userId,
  });
  return typeof settled === "string" ? err({ code: settled }) : ok(settled);
}

/** Puts everything back as it was before settling. Payments received must be undone first. */
export async function undoSettlement(
  context: TenantContext,
  settlementId: string,
  settlements: SettlementRepository,
): Promise<Result<void, AppError>> {
  const outcome = await settlements.undoSettlement(context.tenantId, settlementId, context.userId);
  return outcome === "undone" ? ok(undefined) : err({ code: outcome });
}

/** A settlement, and whether the failure behind it still counts (an official one can be retracted). */
export type SettlementSummary = Settlement & { readonly isFailureInForce: boolean };

export async function listSettlementSummaries(
  context: TenantContext,
  dependencies: {
    readonly settlements: SettlementRepository;
    readonly resolutions: ResolutionRepository;
    readonly asOf: IsoDate;
  },
): Promise<readonly SettlementSummary[]> {
  const settlements = await dependencies.settlements.listSettlements(context.tenantId);
  if (settlements.length === 0) return [];
  const resolutions = await dependencies.resolutions.listResolutions(context.tenantId, dependencies.asOf);
  return settlements.map((settlement) => ({
    ...settlement,
    isFailureInForce: resolutions.some(({ institutionId }) => institutionId === settlement.institutionId),
  }));
}

async function prepareSettlement(
  context: TenantContext,
  coverage: HouseholdCoverage,
  institutionId: string,
  dependencies: Pick<CoverageDependencies, "owners">,
): Promise<Result<PreparedSettlement, AppError>> {
  const frozen = listFrozenInstitutions(coverage).find(
    ({ resolution }) => resolution.institutionId === institutionId,
  );
  if (frozen === undefined) return err({ code: "nothing_to_settle" });
  const isDebt = (positionId: string): boolean =>
    coverage.positions.get(positionId)?.instrument.instrumentType === "liability";
  const positionIds = frozen.positionIds.filter((positionId) => !isDebt(positionId));
  if (positionIds.length === 0) return err({ code: "nothing_to_settle" });
  if (!frozen.isComplete) return err({ code: "settlement_incomplete" });

  const ownersByAccount = groupBy(
    await dependencies.owners.listAccountOwners(context.tenantId),
    ({ accountId }) => accountId,
  );
  const memberParts = (accountId: string | undefined): readonly MemberPart[] => {
    const owners = ownersByAccount.get(accountId ?? "") ?? [];
    return toCoverageOwners(owners).flatMap(({ shareFraction }, index) => {
      const owner = owners[index];
      return owner === undefined || owner.householdMemberId === null || shareFraction === undefined
        ? []
        : [{ householdMemberId: owner.householdMemberId, name: owner.name, fraction: shareFraction }];
    });
  };

  const rates = listRates(coverage, frozen);
  const debtPositionIds = frozen.positionIds.filter(isDebt);
  const debtsByMember = new Map<string, PersonalDebt[]>();
  for (const debtId of debtPositionIds) {
    const position = coverage.positions.get(debtId);
    const currency = parseCurrencyCode(position?.instrument.currency ?? "");
    if (position === undefined || position.latest === null || !currency.ok) continue;
    const amount = createMoney(position.latest.principalAmount, currency.value);
    const overdue = createMoney(position.latest.overdueAmount ?? "0", currency.value);
    for (const { householdMemberId, fraction } of memberParts(position.accountId)) {
      const debts = debtsByMember.get(householdMemberId) ?? [];
      debtsByMember.set(householdMemberId, debts);
      debts.push({
        debtId,
        amount: multiplyMoney(amount, fraction),
        overdue: multiplyMoney(overdue, fraction),
      });
    }
  }

  const parts = [...listUnitParts(frozen, memberParts), ...listElsewhereParts(coverage, frozen, memberParts)];
  const shares = [
    ...groupBy(parts, ({ householdMemberId, currency }) => `${householdMemberId}/${currency}`).values(),
  ].flatMap((group): ProposedShare[] => {
    const [first] = group;
    if (first === undefined) return [];
    const { householdMemberId, ownerName, currency } = first;
    const sum = (bucket: "insured" | "netted" | "claim"): Money =>
      sumMoney(
        group.map((part) => part[bucket]),
        currency,
      );
    return [
      {
        householdMemberId,
        ownerName,
        currency,
        insured: sum("insured"),
        netted: sum("netted"),
        claim: sum("claim"),
        debt: sumDebts(debtsByMember.get(householdMemberId) ?? [], currency, rates),
      },
    ];
  });
  // The rules of the scheme that pays; none when no scheme covers the institution.
  const applied = frozen.evaluations.find(({ isMember }) => isMember)?.applied;
  return ok({
    proposal: {
      institutionId,
      name: frozen.name,
      resolutionDate: frozen.resolution.resolutionDate,
      positionIds,
      shares: shares.filter(({ insured, netted, claim }) => ![insured, netted, claim].every(isZeroMoney)),
      rules:
        applied === undefined ? undefined : { schemeId: applied.scheme.id, rulesHash: applied.rulesHash },
    },
    debtPositionIds,
    debtsByMember,
    rates,
  });
}

/** Each person's part of the evaluated money; a joint account covered as a whole is divided by its shares. */
function listUnitParts(
  frozen: FrozenInstitution,
  memberParts: (accountId: string | undefined) => readonly MemberPart[],
): readonly SettledShare[] {
  return frozen.evaluations
    .flatMap(({ units }) => units)
    .flatMap((unit): SettledShare[] => {
      const { currency } = unit.total;
      if (unit.ownerId !== null) {
        return [
          {
            householdMemberId: unit.ownerId,
            ownerName: unit.ownerName ?? "",
            currency,
            insured: unit.covered,
            netted: unit.netted,
            claim: unit.uncovered,
          },
        ];
      }
      const members = memberParts(unit.accountId ?? undefined);
      const weights = members.map(({ fraction }) => fraction);
      const [insured, netted, claim] = [unit.covered, unit.netted, unit.uncovered].map((amount) =>
        allocateMoney(amount, weights),
      );
      const zero = createMoney("0", currency);
      return members.map(({ householdMemberId, name }, index) => ({
        householdMemberId,
        ownerName: name,
        currency,
        insured: insured?.[index] ?? zero,
        netted: netted?.[index] ?? zero,
        claim: claim?.[index] ?? zero,
      }));
    });
}

/** What the institution issued but is kept elsewhere is left to claim in full, in its own currency. */
function listElsewhereParts(
  coverage: HouseholdCoverage,
  frozen: FrozenInstitution,
  memberParts: (accountId: string | undefined) => readonly MemberPart[],
): readonly SettledShare[] {
  return frozen.elsewhere.flatMap(({ positionId, value }) => {
    const members = memberParts(coverage.positions.get(positionId)?.accountId);
    const amounts = allocateMoney(
      value,
      members.map(({ fraction }) => fraction),
    );
    const zero = createMoney("0", value.currency);
    return members.map(({ householdMemberId, name }, index) => ({
      householdMemberId,
      ownerName: name,
      currency: value.currency,
      insured: zero,
      netted: zero,
      claim: amounts[index] ?? zero,
    }));
  });
}

/** The authority's rates first, then the ones the coverage used. */
function listRates(coverage: HouseholdCoverage, frozen: FrozenInstitution): readonly ExchangeRate[] {
  return [
    ...frozen.resolution.exchangeRates,
    ...coverage.rates.flatMap((stored) => {
      const base = parseCurrencyCode(stored.base);
      const quote = parseCurrencyCode(stored.quote);
      return base.ok && quote.ok ? [createExchangeRate(base.value, quote.value, stored.rate)] : [];
    }),
  ];
}

function sumDebts(
  debts: readonly PersonalDebt[],
  currency: CurrencyCode,
  rates: readonly ExchangeRate[],
): Money | undefined {
  const converted = debts.map(({ amount }) => convertWithRates(amount, currency, rates));
  const known = converted.filter((amount) => amount !== undefined);
  return known.length < converted.length ? undefined : roundMoney(sumMoney(known, currency));
}

const hasSameElements = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && new Set(a).size === a.length && a.every((value) => b.includes(value));
