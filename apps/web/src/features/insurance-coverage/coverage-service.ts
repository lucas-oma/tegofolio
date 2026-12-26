// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateHouseholdFraction,
  createExchangeRate,
  createMoney,
  Decimal,
  DEPOSIT_PURPOSES,
  DEPOSITOR_EXCLUSIONS,
  err,
  evaluateSchemeCoverage,
  findSchemeForPosition,
  getParameterValueAt,
  getSchemeVersionAt,
  isInstrumentType,
  multiplyMoney,
  ok,
  parseCurrencyCode,
  sumMoney,
  takeCoverageUnitFraction,
  type CoverageAmounts,
  type CoverageDebt,
  type CoverageExclusion,
  type CoverageOwner,
  type CoveragePosition,
  type CoverageUnit,
  type CurrencyCode,
  type ExchangeRate,
  type InstrumentType,
  isRateForPair,
  type InsuranceScheme,
  type IsoDate,
  type Money,
  type ParameterValue,
  type Result,
  type SchemeAssignment,
  type SchemeCoverage,
  type SchemeVersion,
  type UndeterminedReason,
} from "@tego/core";
import { type CalendarReference, type InsuranceRules, type StoredInsuranceScheme } from "@tego/db";

import { type AppError } from "../../server/domain-error-mapping";
import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountOwner, type OwnerRepository } from "../accounts/owner-repository";
import { calculateHouseholdFractionByAccount, toOwnershipShare } from "../accounts/owner-service";
import { type BalanceRepository, type PositionWithBalance } from "../balances/balance-repository";
import { type DepositValue } from "../fixed-income/calculate-deposit-value";
import { type CalendarLoader } from "../fixed-income/cashflow-service";
import { type ReturnsRepository } from "../fixed-income/returns-repository";
import { calculateDepositValues } from "../fixed-income/returns-service";
import { type FxRateRepository, type StoredFxRate } from "../fx/fx-rate-repository";
import {
  type FrozenPositions,
  type InstitutionResolution,
  type ResolutionRepository,
  type StoppedPositions,
} from "../resolutions/resolution-repository";
import { type CoverageDetailRepository } from "./coverage-detail-repository";
import { type SetOwnershipCategoryInput } from "./coverage-detail-schemas";
import { type CoverageRepository, type NamedInstitution } from "./coverage-repository";

/** Why a position's coverage can't be worked out: the evaluator's reasons plus missing data before it. */
export type HouseholdUndeterminedReason =
  UndeterminedReason | "missing_value" | "missing_scheme_version" | "missing_parameter_value";

/** A person's coverage at an institution. */
export type HouseholdCoverageUnit = CoverageUnit & {
  readonly ownerName: string | null;
  /**
   * The amounts if only overdue debts were deducted. Given when the scheme's source hasn't confirmed that all
   * debts are, and more money would be left uncovered.
   */
  readonly ifOnlyOverdueNetted: CoverageAmounts | undefined;
};

/** Coverage at one institution (or group, for schemes whose cap is per group) under one scheme. */
export type InstitutionCoverage = {
  readonly institutionKey: string;
  readonly name: string;
  readonly schemeId: string;
  /** `false` when no scheme covers the institution. */
  readonly isMember: boolean;
  readonly applied: AppliedScheme;
  /** Set when the institution failed: the amounts are those of its resolution date. */
  readonly resolution: InstitutionResolution | undefined;
  /** One per household member; `ownerName` is `null` for a joint account covered as a whole. */
  readonly units: readonly HouseholdCoverageUnit[];
};

/** The rules behind the numbers, so every one can be traced to its source. */
export type AppliedScheme = Pick<SchemeCoverage, "version" | "activeOverrideIds"> &
  Pick<StoredInsuranceScheme, "scheme"> & {
    readonly rulesHash: string;
    /** The value a cap set as a multiple comes from (e.g. a minimum wage). */
    readonly capParameter: ParameterValue | undefined;
  };

/** The household's part of an open position, or of a debt, and who owes or holds the money. */
export type HouseholdHolding = {
  readonly positionId: string;
  readonly instrumentType: InstrumentType;
  readonly value: Money;
  /** The issuer, or the account's institution; `undefined` for cash at home and the like. */
  readonly issuer: NamedInstitution | undefined;
  /** The institution where the account is. */
  readonly holder: NamedInstitution | undefined;
};

export type HouseholdCoverage = {
  readonly asOf: IsoDate;
  /** Every position with a known value, whether or not a scheme covers it. */
  readonly holdings: readonly HouseholdHolding[];
  /** One per scheme currency; amounts in different currencies are never added up. */
  readonly totals: readonly CoverageAmounts[];
  /** Those with uncovered money first, then by name. */
  readonly institutions: readonly InstitutionCoverage[];
  readonly undetermined: readonly {
    readonly positionId: string;
    readonly reason: HouseholdUndeterminedReason;
  }[];
  /** Money held at no institution (e.g. cash at home), which no scheme can cover. */
  readonly outsideInstitutions: readonly Money[];
  readonly schemes: readonly AppliedScheme[];
  readonly rates: readonly StoredFxRate[];
  readonly missingRates: readonly { readonly base: CurrencyCode; readonly quote: CurrencyCode }[];
  /** Positions and debts at failed institutions (ADR-0028 §3). */
  readonly frozen: FrozenPositions;
  /** The same, plus what a settlement already closed. */
  readonly stopped: StoppedPositions;
  /** The household's open positions, by id. */
  readonly positions: ReadonlyMap<string, PositionWithBalance>;
};

export type CoverageDependencies = {
  readonly balances: BalanceRepository;
  readonly owners: OwnerRepository;
  readonly coverage: CoverageRepository;
  readonly coverageDetails: CoverageDetailRepository;
  readonly fxRates: FxRateRepository;
  readonly loadRules: () => Promise<InsuranceRules>;
  readonly loadCalendar: CalendarLoader;
  readonly returns: ReturnsRepository;
  readonly resolutions: ResolutionRepository;
  readonly asOf: IsoDate;
};

/** What one scheme answers for, on one date: today, or the day an institution failed. */
type SchemeGroup = {
  readonly asOf: IsoDate;
  readonly resolution: InstitutionResolution | undefined;
  readonly stored: StoredInsuranceScheme;
  readonly isMemberByInstitution: Map<string, boolean>;
  readonly positions: CoveragePosition[];
  readonly debts: CoverageDebt[];
};

/**
 * How much of the household's money deposit insurance covers on `asOf`, by institution and person
 * (ADR-0027). It's computed from the ledger on each call. Only the household's part of shared accounts
 * counts, and whatever can't be worked out is listed with its reason, never shown as covered or uncovered.
 * Money at a failed institution is evaluated on its resolution date, with the exchange rates set for it.
 */
export async function getHouseholdCoverage(
  context: TenantContext,
  dependencies: CoverageDependencies,
): Promise<Result<HouseholdCoverage, AppError>> {
  const { tenantId } = context;
  const { asOf } = dependencies;
  const [positions, accounts, institutions, owners, declared, rules] = await Promise.all([
    dependencies.balances.listPositionsWithLatestBalance(tenantId),
    dependencies.coverage.listAccounts(tenantId),
    dependencies.coverage.listInstitutions(tenantId),
    dependencies.owners.listAccountOwners(tenantId),
    dependencies.coverageDetails.listExclusions(tenantId),
    dependencies.loadRules(),
  ]);
  const accountById = new Map(accounts.map((account) => [account.accountId, account]));
  const institutionById = new Map(institutions.map((entry) => [entry.institutionId, entry]));
  const ownersByAccount = groupBy(owners, ({ accountId }) => accountId);
  const fractionByAccount = calculateHouseholdFractionByAccount(owners);
  const memberNames = new Map(
    owners.flatMap(({ householdMemberId, name }) =>
      householdMemberId === null ? [] : [[householdMemberId, name] as const],
    ),
  );
  const frozen = await dependencies.resolutions.listFrozenPositions(tenantId, asOf);
  const depositValues = await calculateDepositValues(tenantId, {
    returns: dependencies.returns,
    loadCalendar: rememberCalendars(dependencies.loadCalendar),
    frozen,
    asOf,
  });

  const groups = new Map<string, SchemeGroup>();
  const undetermined: { positionId: string; reason: HouseholdUndeterminedReason }[] = [];
  const outside: Money[] = [];
  const holdings: HouseholdHolding[] = [];

  for (const position of positions) {
    const { positionId, accountId, instrument } = position;
    const { instrumentType } = instrument;
    const account = accountById.get(accountId);
    if (account === undefined || !isInstrumentType(instrumentType)) continue;
    const value = getPositionValue(position, depositValues);
    if (value === undefined) {
      undetermined.push({ positionId, reason: "missing_value" });
      continue;
    }

    const accountInstitution = institutionById.get(account.institutionId ?? "");
    // Owed by the insurance or the liquidation, so it depends on no institution and no scheme covers it.
    if (instrumentType === "claim") {
      const claimed = multiplyMoney(value.principal, fractionByAccount.get(accountId) ?? new Decimal(1));
      holdings.push({
        positionId,
        instrumentType,
        value: claimed,
        issuer: undefined,
        holder: accountInstitution,
      });
      continue;
    }
    const issuer = institutionById.get(instrument.issuerInstitutionId ?? "") ?? accountInstitution;
    const whole = sumMoney([value.principal, value.accruedInterest], value.principal.currency);
    const householdValue = multiplyMoney(whole, fractionByAccount.get(accountId) ?? new Decimal(1));
    holdings.push({ positionId, instrumentType, value: householdValue, issuer, holder: accountInstitution });
    if (issuer === undefined) {
      if (instrumentType !== "liability") outside.push(householdValue);
      continue;
    }
    const failure = frozen.get(positionId);
    const assignment = findSchemeForPosition({
      schemes: rules.schemes.map(({ scheme }) => scheme),
      asOf: failure?.resolutionDate ?? asOf,
      instrumentType,
      issuer,
      holder: accountInstitution ?? issuer,
    });
    // Custody protection answers for whoever keeps the product, which didn't fail.
    const resolution = failure?.institutionId === assignment?.institution.institutionId ? failure : undefined;
    const group =
      assignment === undefined
        ? undefined
        : findOrAddGroup(groups, rules, assignment, { asOf: resolution?.resolutionDate ?? asOf, resolution });
    if (assignment === undefined || group === undefined) {
      undetermined.push({ positionId, reason: "missing_scheme_version" });
      continue;
    }

    const { institution } = assignment;
    group.isMemberByInstitution.set(institution.institutionId, assignment.isMember);
    const holding = {
      accountId,
      institution,
      owners: toCoverageOwners(ownersByAccount.get(accountId) ?? []),
      ownershipCategory: account.ownershipCategory ?? undefined,
    };
    if (instrumentType === "liability") {
      const { currency } = value.principal;
      const overdue = position.latest?.overdueAmount ?? null;
      group.debts.push({
        ...holding,
        debtId: positionId,
        amount: value.principal,
        overdueAmount: overdue === null ? undefined : createMoney(overdue, currency),
      });
      continue;
    }
    group.positions.push({
      ...holding,
      ...value,
      positionId,
      instrumentType,
      // A recorded balance is what the position was worth; a value from terms isn't a market price.
      marketValue: instrument.valuationMode === "accrual" ? undefined : whole,
      depositPurpose: DEPOSIT_PURPOSES.find((purpose) => purpose === position.depositPurpose),
    });
  }

  const exclusions = declared.flatMap(
    ({ householdMemberId, institutionId, exclusion }): CoverageExclusion[] => {
      const known = DEPOSITOR_EXCLUSIONS.find((candidate) => candidate === exclusion);
      return known === undefined ? [] : [{ ownerId: householdMemberId, institutionId, exclusion: known }];
    },
  );
  const evaluated: InstitutionCoverage[] = [];
  const schemes: AppliedScheme[] = [];
  const rates = new Map<string, StoredFxRate>();
  const missingRates = new Map<string, { base: CurrencyCode; quote: CurrencyCode }>();

  for (const group of groups.values()) {
    if (group.positions.length === 0) continue; // only debts: nothing to cover
    const { scheme, currency: reportingCurrency, rulesHashByEffectiveFrom } = group.stored;
    const input = {
      scheme,
      parameterSeries: rules.parameterSeries,
      asOf: group.asOf,
      reportingCurrency,
      positions: group.positions,
      debts: group.debts,
      exclusions,
      payouts: [],
    };
    const storedRates = new Map<ExchangeRate, StoredFxRate | undefined>();
    for (const base of listForeignCurrencies(group)) {
      const prescribed = group.resolution?.exchangeRates.find((rate) =>
        isRateForPair(rate, base, reportingCurrency),
      );
      if (prescribed !== undefined) {
        storedRates.set(prescribed, undefined);
        continue;
      }
      const stored = await dependencies.fxRates.findLatestRate(tenantId, base, reportingCurrency, {
        onOrBefore: group.asOf,
      });
      if (stored === undefined) {
        missingRates.set(`${base}/${reportingCurrency}`, { base, quote: reportingCurrency });
        continue;
      }
      const from = parseCurrencyCode(stored.base);
      const to = parseCurrencyCode(stored.quote);
      if (from.ok && to.ok) {
        storedRates.set(createExchangeRate(from.value, to.value, stored.rate), stored);
      }
    }
    const coverage = evaluateSchemeCoverage({ ...input, rates: [...storedRates.keys()] });
    if (!coverage.ok) {
      const { code } = coverage.error;
      undetermined.push(...group.positions.map(({ positionId }) => ({ positionId, reason: code })));
      continue;
    }

    for (const rate of coverage.value.ratesUsed) {
      const stored = storedRates.get(rate);
      if (stored !== undefined) rates.set(stored.id, stored);
    }
    for (const { positionId, ownerId, reason } of coverage.value.undetermined) {
      if (ownerId === null || memberNames.has(ownerId)) undetermined.push({ positionId, reason });
    }
    const { version, activeOverrideIds } = coverage.value;
    const applied: AppliedScheme = {
      scheme,
      version,
      activeOverrideIds,
      rulesHash: rulesHashByEffectiveFrom.get(version.effectiveFrom) ?? "",
      capParameter:
        version.cap.type === "parameter_multiple"
          ? getParameterValueAt(rules.parameterSeries, version.cap.parameterSeriesId, group.asOf)
          : undefined,
    };
    const isListed = schemes.some((other) => toAppliedSchemeKey(other) === toAppliedSchemeKey(applied));
    if (!isListed) schemes.push(applied);
    const toHouseholdUnit = (unit: CoverageUnit): CoverageUnit =>
      takeCoverageUnitFraction(
        unit,
        unit.ownerId === null
          ? (fractionByAccount.get(unit.accountId ?? "") ?? new Decimal(1))
          : new Decimal(1),
      );
    const alternative =
      group.debts.length > 0 && isAllDebtNettingUnconfirmed(version)
        ? evaluateSchemeCoverage({
            ...input,
            scheme: nettingOnlyOverdueDebts(scheme),
            rates: [...storedRates.keys()],
          })
        : undefined;
    const alternativeUnits = new Map(
      alternative?.ok === true ? alternative.value.units.map((unit) => [toUnitKey(unit), unit]) : [],
    );
    const findWorseAlternative = (unit: CoverageUnit): CoverageAmounts | undefined => {
      const other = alternativeUnits.get(toUnitKey(unit));
      return other?.uncovered.amount.greaterThan(unit.uncovered.amount) === true
        ? toHouseholdUnit(other)
        : undefined;
    };
    const units = coverage.value.units
      .filter(({ ownerId }) => ownerId === null || memberNames.has(ownerId))
      .map((unit) => ({
        ...toHouseholdUnit(unit),
        ifOnlyOverdueNetted: findWorseAlternative(unit),
        ownerName: unit.ownerId === null ? null : (memberNames.get(unit.ownerId) ?? null),
      }));
    for (const [institutionKey, institutionUnits] of groupBy(units, (unit) => unit.institutionKey)) {
      const members = group.positions
        .map(({ institution }) => institutionById.get(institution.institutionId))
        .filter(
          (entry): entry is NamedInstitution =>
            entry !== undefined &&
            (entry.institutionId === institutionKey || entry.groupKey === institutionKey),
        );
      evaluated.push({
        institutionKey,
        name: [...new Set(members.map(({ name }) => name))].join(" · "),
        schemeId: scheme.id,
        applied,
        resolution: group.resolution,
        isMember: members.some(
          ({ institutionId }) => group.isMemberByInstitution.get(institutionId) === true,
        ),
        units: institutionUnits,
      });
    }
  }

  const hasUncovered = ({ units }: InstitutionCoverage): boolean =>
    units.some(({ uncovered }) => !uncovered.amount.isZero());
  return ok({
    asOf,
    holdings,
    totals: sumByCurrency(evaluated.flatMap(({ units }) => units)),
    institutions: evaluated.sort(
      (a, b) => Number(hasUncovered(b)) - Number(hasUncovered(a)) || a.name.localeCompare(b.name),
    ),
    undetermined: [
      ...new Map(undetermined.map((entry) => [`${entry.positionId}/${entry.reason}`, entry])).values(),
    ],
    outsideInstitutions: [...groupBy(outside, ({ currency }) => currency)].map(([currency, amounts]) =>
      sumMoney(amounts, currency),
    ),
    schemes,
    rates: [...rates.values()],
    missingRates: [...missingRates.values()],
    frozen,
    stopped: await dependencies.resolutions.listStoppedPositions(tenantId, asOf),
    positions: new Map(positions.map((position) => [position.positionId, position])),
  });
}

/** The ownership categories to choose from at an institution; empty when its scheme doesn't use them. */
export function listOwnershipCategoryIds(options: {
  readonly rules: InsuranceRules;
  readonly institution: NamedInstitution;
  readonly asOf: IsoDate;
}): readonly string[] {
  const assignment = findSchemeForPosition({
    schemes: options.rules.schemes.map(({ scheme }) => scheme),
    asOf: options.asOf,
    instrumentType: "savings_account",
    issuer: options.institution,
    holder: options.institution,
  });
  if (assignment?.isMember !== true) return [];
  const version = getSchemeVersionAt(assignment.scheme, options.asOf);
  return version?.scope === "per_person_per_ownership_category"
    ? (version.ownershipCategories ?? []).map(({ id }) => id)
    : [];
}

/** Records an account's ownership category, when its institution's scheme sets the cap by category. */
export async function setOwnershipCategory(
  context: TenantContext,
  input: SetOwnershipCategoryInput,
  dependencies: Pick<CoverageDependencies, "coverage" | "loadRules" | "asOf">,
): Promise<Result<void, AppError>> {
  const { coverage } = dependencies;
  const account = (await coverage.listAccounts(context.tenantId)).find(
    ({ accountId }) => accountId === input.accountId,
  );
  if (account === undefined) return err({ code: "account_not_found" });
  const institution = (await coverage.listInstitutions(context.tenantId)).find(
    ({ institutionId }) => institutionId === account.institutionId,
  );
  if (institution === undefined) return err({ code: "institution_not_found" });
  const categoryIds = listOwnershipCategoryIds({
    rules: await dependencies.loadRules(),
    institution,
    asOf: dependencies.asOf,
  });
  if (input.ownershipCategory !== null && !categoryIds.includes(input.ownershipCategory)) {
    return err({ code: "invalid_request" });
  }
  await coverage.updateOwnershipCategory(context.tenantId, account.accountId, input.ownershipCategory);
  return ok(undefined);
}

/** Whether a version deducts every debt but its source still has to confirm it. */
function isAllDebtNettingUnconfirmed(version: SchemeVersion): boolean {
  return version.debtNetting === "all" && version.sources["debtNetting"]?.todoVerify !== undefined;
}

function nettingOnlyOverdueDebts(scheme: InsuranceScheme): InsuranceScheme {
  return {
    ...scheme,
    versions: scheme.versions.map((version) => ({ ...version, debtNetting: "overdue" })),
  };
}

const toUnitKey = ({ ownerId, institutionKey, ownershipCategory, accountId }: CoverageUnit): string =>
  JSON.stringify([ownerId, institutionKey, ownershipCategory, accountId]);

/** Loads each calendar once, however many deposits use it. */
function rememberCalendars(loadCalendar: CalendarLoader): CalendarLoader {
  const loaded = new Map<string, ReturnType<CalendarLoader>>();
  return (reference: CalendarReference) => {
    const key = `${reference.jurisdictionCode}/${reference.calendarKey}`;
    const calendar = loaded.get(key) ?? loadCalendar(reference);
    loaded.set(key, calendar);
    return calendar;
  };
}

function getPositionValue(
  { positionId, instrument, latest }: PositionWithBalance,
  depositValues: ReadonlyMap<string, DepositValue>,
): DepositValue | undefined {
  if (instrument.valuationMode === "accrual") return depositValues.get(positionId);
  const currency = parseCurrencyCode(instrument.currency);
  if (!currency.ok || latest === null) return undefined;
  return {
    principal: createMoney(latest.principalAmount, currency.value),
    accruedInterest: createMoney(latest.accruedInterestAmount ?? "0", currency.value),
  };
}

/** Tells apart one scheme's rules on different dates. */
export const toAppliedSchemeKey = ({ scheme, version, capParameter }: AppliedScheme): string =>
  [scheme.id, version.effectiveFrom, capParameter?.effectiveFrom ?? ""].join("/");

function findOrAddGroup(
  groups: Map<string, SchemeGroup>,
  rules: InsuranceRules,
  { scheme }: SchemeAssignment,
  moment: Pick<SchemeGroup, "asOf" | "resolution">,
): SchemeGroup | undefined {
  const key = `${scheme.id}/${moment.resolution?.eventId ?? ""}`;
  const existing = groups.get(key);
  if (existing !== undefined) return existing;
  const stored = rules.schemes.find((entry) => entry.scheme.id === scheme.id);
  if (stored === undefined) return undefined;
  const group: SchemeGroup = {
    ...moment,
    stored,
    isMemberByInstitution: new Map(),
    positions: [],
    debts: [],
  };
  groups.set(key, group);
  return group;
}

/** Owners as the evaluator takes them. Each outside co-owner is a separate person. */
export function toCoverageOwners(owners: readonly AccountOwner[]): readonly CoverageOwner[] {
  return owners.map((owner) => ({
    ownerId: owner.householdMemberId ?? owner.accountOwnerId,
    shareFraction: calculateHouseholdFraction(
      owners.map((other) => ({ ...toOwnershipShare(other), isHouseholdMember: other === owner })),
    ),
  }));
}

function listForeignCurrencies(group: SchemeGroup): readonly CurrencyCode[] {
  const currencies = [
    ...group.positions.map(({ principal }) => principal.currency),
    ...group.debts.map(({ amount }) => amount.currency),
  ];
  return [...new Set(currencies)].filter((currency) => currency !== group.stored.currency);
}

function sumByCurrency(units: readonly CoverageUnit[]): readonly CoverageAmounts[] {
  return [...groupBy(units, ({ total }) => total.currency)].map(([currency, group]) => {
    const sum = (bucket: keyof CoverageAmounts): Money =>
      sumMoney(
        group.map((unit) => unit[bucket]),
        currency,
      );
    return {
      total: sum("total"),
      covered: sum("covered"),
      netted: sum("netted"),
      uncovered: sum("uncovered"),
    };
  });
}
