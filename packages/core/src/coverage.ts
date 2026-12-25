// SPDX-License-Identifier: AGPL-3.0-only
import { allocateMoney, roundMoneyParts } from "./allocate-money";
import {
  convertForCoverage,
  findIneligibility,
  getCoveredBase,
  getInstitutionKey,
  splitAmongOwners,
  toUnitKeyText,
  type UnitKey,
} from "./coverage-shares";
import {
  UNCOVERED_REASONS,
  type CoverageError,
  type CoverageInput,
  type CoverageOwner,
  type CoverageUnit,
  type PositionCoverage,
  type SchemeCoverage,
  type UncoveredReason,
  type UndeterminedPosition,
  type UndeterminedReason,
} from "./coverage-types";
import {
  applyCoverageLimits,
  limitOrdinaryCoverage,
  type EligibleItem,
  type ItemOutcome,
} from "./coverage-waterfall";
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type ExchangeRate } from "./fx";
import { type CapRule, type DepositorExclusion, type SchemeVersion } from "./insurance-scheme";
import { InvariantViolationError } from "./invariant-violation-error";
import { addMonths, isAfter } from "./iso-date";
import { createMoney, isNegativeMoney, roundMoney, sumMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";
import {
  getCapAt,
  getCapCurrency,
  getSchemeOverridesAt,
  getSchemeVersionAt,
  type MissingParameterValueError,
  type ResolvedCap,
} from "./scheme-rules";

type IneligiblePart = {
  readonly positionId: string;
  readonly reason: UncoveredReason;
  readonly amount: Decimal;
};

type UnitDraft = {
  readonly key: UnitKey;
  readonly ownerIds: ReadonlySet<string>;
  readonly institutionIds: Set<string>;
  readonly items: Omit<EligibleItem, "isFullyCovered">[];
  readonly fullyCoveredPositionIds: Set<string>;
  readonly ineligible: IneligiblePart[];
  debt: Decimal;
};

/** Something unknown that affects some owners' units (every owner when `ownerIds` is empty). */
type Unknown = {
  /** `undefined` affects every institution. */
  readonly institutionKey: string | undefined;
  readonly ownerIds: readonly string[];
  readonly reason: UndeterminedReason;
};

type EvaluatedUnit = {
  readonly draft: UnitDraft;
  readonly cap: ResolvedCap;
  readonly outcomes: readonly ItemOutcome[];
  readonly isNettingOrderAssumed: boolean;
};

const ZERO = new Decimal(0);

/**
 * How much of the given positions `scheme` covers on `asOf`, per scope unit (ADR-0027). Rules are data; the
 * result names the version applied. What can't be worked out is reported as undetermined, never guessed.
 *
 * Positions at institutions outside the scheme come back as uncovered **by this scheme**.
 */
export function evaluateSchemeCoverage(input: CoverageInput): Result<SchemeCoverage, CoverageError> {
  const { scheme, asOf } = input;
  assertValidAmounts(input);
  const version = getSchemeVersionAt(scheme, asOf);
  if (version === undefined) {
    return err({ code: "missing_scheme_version", details: { schemeId: scheme.id, asOf } });
  }
  const currency = getCapCurrency(version.cap) ?? input.reportingCurrency;
  const ratesUsed = new Set<ExchangeRate>();
  const collected = collectUnits(input, { version, currency, ratesUsed });

  const evaluated: EvaluatedUnit[] = [];
  for (const draft of collected.units) {
    const unit = evaluateUnit(input, { version, currency, draft });
    if (!unit.ok) return unit;
    evaluated.push(unit.value);
  }
  const limited = applyGlobalLimits(input, { version, currency, ratesUsed, units: evaluated });
  if (!limited.ok) return limited;

  return ok({
    schemeId: scheme.id,
    version,
    activeOverrideIds: getSchemeOverridesAt(scheme, asOf).map(({ id }) => id),
    asOf,
    currency,
    units: limited.value.units.map((unit) => toCoverageUnit(unit, currency, collected.unknowns)),
    undetermined: [...collected.undetermined, ...limited.value.undetermined].sort(
      (a, b) => compareText(a.positionId, b.positionId) || compareText(a.ownerId ?? "", b.ownerId ?? ""),
    ),
    ratesUsed: input.rates.filter((rate) => ratesUsed.has(rate)),
  });
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function assertValidAmounts(input: CoverageInput): void {
  const amounts = [
    ...input.positions.flatMap(({ principal, accruedInterest, marketValue }) => [
      principal,
      accruedInterest,
      marketValue,
    ]),
    ...input.debts.flatMap(({ amount, overdueAmount }) => [amount, overdueAmount]),
    ...input.payouts.map(({ amount }) => amount),
  ];
  if (amounts.some((amount) => amount !== undefined && isNegativeMoney(amount))) {
    throw new InvariantViolationError("negative_coverage_amount", "Coverage amounts can't be negative");
  }
  for (const { amount, overdueAmount } of input.debts) {
    if (overdueAmount === undefined) continue;
    if (overdueAmount.currency !== amount.currency || overdueAmount.amount.greaterThan(amount.amount)) {
      throw new InvariantViolationError("invalid_overdue_amount", "The overdue part can't exceed the debt");
    }
  }
}

function isAffectedBy(draft: UnitDraft, unknown: Unknown): boolean {
  return (
    (unknown.institutionKey === undefined || unknown.institutionKey === draft.key.institutionKey) &&
    (unknown.ownerIds.length === 0 || unknown.ownerIds.some((ownerId) => draft.ownerIds.has(ownerId)))
  );
}

const toOwnerIds = (owners: readonly CoverageOwner[]): readonly string[] =>
  owners.map(({ ownerId }) => ownerId);

/** Assigns every position and debt to its units, converted to `currency`. */
function collectUnits(
  input: CoverageInput,
  context: {
    readonly version: SchemeVersion;
    readonly currency: CurrencyCode;
    readonly ratesUsed: Set<ExchangeRate>;
  },
): {
  readonly units: readonly UnitDraft[];
  readonly undetermined: readonly UndeterminedPosition[];
  readonly unknowns: readonly Unknown[];
} {
  const { version, currency, ratesUsed } = context;
  const convert = (money: Money): Result<Decimal, "missing_fx_rate"> =>
    convertForCoverage(money, { to: currency, rates: input.rates, ratesUsed });
  const unitsByKey = new Map<string, UnitDraft>();
  const undetermined: UndeterminedPosition[] = [];
  const unknowns: Unknown[] = [];

  // Sorted, so rounding never depends on the order the caller passes positions in.
  const positions = [...input.positions].sort((a, b) => compareText(a.positionId, b.positionId));
  for (const position of positions) {
    const { positionId, institution, owners } = position;
    const reportUnknown = (reason: UndeterminedReason): void => {
      undetermined.push({ positionId, ownerId: null, reason });
      unknowns.push({
        institutionKey: getInstitutionKey(version, institution),
        ownerIds: toOwnerIds(owners),
        reason,
      });
    };

    const ineligibility = findIneligibility(version, position);
    const value =
      ineligibility === undefined
        ? getCoveredBase(version, position)
        : ok({
            base: position.marketValue ?? sumMoney([position.principal], position.principal.currency),
            accruedOutsideBase:
              position.marketValue === undefined && position.accruedInterest !== undefined
                ? position.accruedInterest
                : createMoney("0", position.principal.currency),
          });
    const shares = splitAmongOwners(version, position, { requiresCategory: ineligibility === undefined });
    if (!shares.ok || !value.ok) {
      reportUnknown(!shares.ok ? shares.error : "missing_market_value");
      continue;
    }
    const base = convert(value.value.base);
    const accrued = convert(value.value.accruedOutsideBase);
    if (!base.ok || !accrued.ok) {
      reportUnknown("missing_fx_rate");
      continue;
    }

    for (const { key, fraction } of shares.value) {
      const text = toUnitKeyText(key);
      const ownerIds = key.ownerId === null ? toOwnerIds(owners) : [key.ownerId];
      const unit = unitsByKey.get(text) ?? {
        key,
        ownerIds: new Set(ownerIds),
        institutionIds: new Set<string>(),
        items: [],
        fullyCoveredPositionIds: new Set<string>(),
        ineligible: [],
        debt: ZERO,
      };
      unitsByKey.set(text, unit);
      unit.institutionIds.add(institution.institutionId);

      const isExcluded = input.exclusions.some(
        ({ ownerId, institutionId, exclusion }) =>
          institutionId === institution.institutionId &&
          ownerIds.includes(ownerId) &&
          version.excludedParties.includes(exclusion),
      );
      const reason = ineligibility ?? (isExcluded ? "excluded_party" : undefined);
      const shareOfBase = base.value.times(fraction);
      const shareOfAccrued = accrued.value.times(fraction);
      if (reason !== undefined) {
        unit.ineligible.push({ positionId, reason, amount: shareOfBase.plus(shareOfAccrued) });
        continue;
      }
      unit.items.push({ positionId, instrumentType: position.instrumentType, eligible: shareOfBase });
      if (!shareOfAccrued.isZero()) {
        unit.ineligible.push({ positionId, reason: "accrued_interest_not_covered", amount: shareOfAccrued });
      }
      const { depositPurpose } = position;
      if (depositPurpose !== undefined && version.fullCoverageExceptions.includes(depositPurpose)) {
        unit.fullyCoveredPositionIds.add(positionId);
      }
    }
  }

  // A debt that can't be placed could lower coverage, so the units it may affect can't be worked out.
  const debtUnknowns =
    version.debtNetting !== "none" ? assignDebts(input, { version, unitsByKey, convert }) : [];
  const units: UnitDraft[] = [];
  for (const [, draft] of [...unitsByKey].sort(([a], [b]) => compareText(a, b))) {
    const unknown = debtUnknowns.find((candidate) => isAffectedBy(draft, candidate));
    if (unknown === undefined || draft.items.length === 0) {
      units.push(draft);
      continue;
    }
    undetermined.push(...toUndetermined(draft, unknown.reason));
  }
  return { units, undetermined, unknowns };
}

function toUndetermined(draft: UnitDraft, reason: UndeterminedReason): readonly UndeterminedPosition[] {
  const positionIds = new Set([...draft.items, ...draft.ineligible].map(({ positionId }) => positionId));
  return [...positionIds].map((positionId) => ({ positionId, ownerId: draft.key.ownerId, reason }));
}

/** Adds each debt to the units it's netted against. Returns the debts that couldn't be placed. */
function assignDebts(
  input: CoverageInput,
  context: {
    readonly version: SchemeVersion;
    readonly unitsByKey: ReadonlyMap<string, UnitDraft>;
    readonly convert: (money: Money) => Result<Decimal, "missing_fx_rate">;
  },
): readonly Unknown[] {
  const { version, unitsByKey, convert } = context;
  const unknowns: Unknown[] = [];
  for (const debt of input.debts) {
    const deducted = version.debtNetting === "overdue" ? debt.overdueAmount : debt.amount;
    if (deducted === undefined || deducted.amount.isZero()) continue;
    const reportUnknown = (reason: UndeterminedReason): void => {
      unknowns.push({
        institutionKey: getInstitutionKey(version, debt.institution),
        ownerIds: toOwnerIds(debt.owners),
        reason,
      });
    };
    const shares = splitAmongOwners(version, debt, { requiresCategory: true });
    const amount = convert(deducted);
    if (!shares.ok || !amount.ok) {
      reportUnknown(!shares.ok ? shares.error : "missing_fx_rate");
      continue;
    }
    for (const { key, fraction } of shares.value) {
      const unit = unitsByKey.get(toUnitKeyText(key));
      if (unit !== undefined) unit.debt = unit.debt.plus(amount.value.times(fraction));
      else if (key.accountId !== null) reportUnknown("unassigned_debt");
    }
  }
  return unknowns;
}

/** Applies overrides, netting, sub-caps, co-insurance and the cap to one unit. */
function evaluateUnit(
  input: CoverageInput,
  context: {
    readonly version: SchemeVersion;
    readonly currency: CurrencyCode;
    readonly draft: UnitDraft;
  },
): Result<EvaluatedUnit, MissingParameterValueError> {
  const { version, currency, draft } = context;
  const hasExclusion = (exclusions: readonly DepositorExclusion[]): boolean =>
    input.exclusions.some(
      ({ ownerId, institutionId, exclusion }) =>
        draft.ownerIds.has(ownerId) &&
        draft.institutionIds.has(institutionId) &&
        exclusions.includes(exclusion),
    );
  const overrides = getSchemeOverridesAt(input.scheme, input.asOf).filter(
    ({ excludedParties }) => !hasExclusion(excludedParties),
  );
  const hasFullCoverage = overrides.some(({ type }) => type === "full_coverage");

  const category = version.ownershipCategories?.find(({ id }) => id === draft.key.ownershipCategory);
  const capRule = overrides.find(({ type }) => type === "cap_override")?.cap ?? category?.cap ?? version.cap;
  const cap = resolveLimit(capRule, input, currency);
  if (!cap.ok) return cap;
  const subCaps: { instrumentTypes: EligibleItem["instrumentType"][]; cap: Decimal }[] = [];
  for (const subCap of version.subCaps ?? []) {
    const resolved = resolveLimit(subCap.cap, input, currency);
    if (!resolved.ok) return resolved;
    if (resolved.value.type === "unlimited") continue;
    subCaps.push({ instrumentTypes: [...subCap.instrumentTypes], cap: resolved.value.amount.amount });
  }

  const options = {
    items: draft.items.map((item) => ({
      ...item,
      isFullyCovered: hasFullCoverage || draft.fullyCoveredPositionIds.has(item.positionId),
    })),
    debt: draft.debt,
    limits: {
      cap: cap.value.type === "limited" ? cap.value.amount.amount : undefined,
      coinsurance: version.coinsurance,
      subCaps,
    },
  };
  const outcomes = applyCoverageLimits({ ...options, nettingOrder: "lowest_coverage" });
  const best = applyCoverageLimits({ ...options, nettingOrder: "highest_coverage" });
  const difference = roundMoney(createMoney(sumCovered(best).minus(sumCovered(outcomes)), currency));
  return ok({
    draft,
    cap: hasFullCoverage ? { type: "unlimited" } : cap.value,
    outcomes,
    isNettingOrderAssumed: !difference.amount.isZero(),
  });
}

function resolveLimit(
  rule: CapRule,
  input: CoverageInput,
  currency: CurrencyCode,
): Result<ResolvedCap, MissingParameterValueError> {
  const capCurrency = getCapCurrency(rule);
  if (capCurrency !== undefined && capCurrency !== currency) {
    throw new InvariantViolationError(
      "scheme_currency_mismatch",
      `Scheme ${input.scheme.id} mixes limits in ${currency} and ${capCurrency}`,
    );
  }
  return getCapAt(rule, input);
}

const sumCovered = (outcomes: readonly ItemOutcome[]): Decimal =>
  outcomes.reduce((sum, { covered }) => sum.plus(covered), ZERO);

const sumOrdinaryCovered = ({ outcomes }: EvaluatedUnit): Decimal =>
  sumCovered(outcomes.filter(({ item }) => !item.isFullyCovered));

/** Applies limits per person across institutions, less what was already paid out in the period. */
function applyGlobalLimits(
  input: CoverageInput,
  context: {
    readonly version: SchemeVersion;
    readonly currency: CurrencyCode;
    readonly ratesUsed: Set<ExchangeRate>;
    readonly units: readonly EvaluatedUnit[];
  },
): Result<
  { readonly units: readonly EvaluatedUnit[]; readonly undetermined: readonly UndeterminedPosition[] },
  MissingParameterValueError
> {
  const { version, currency, ratesUsed } = context;
  let units = context.units;
  const undetermined: UndeterminedPosition[] = [];

  for (const limit of version.globalLimits ?? []) {
    const resolved = resolveLimit(limit.cap, input, currency);
    if (!resolved.ok) return resolved;
    if (resolved.value.type === "unlimited") continue;
    const periodStart = addMonths(input.asOf, -limit.periodMonths);

    const next: EvaluatedUnit[] = [];
    for (const owned of groupByOwner(units)) {
      const ownerIds = owned[0]?.draft.ownerIds ?? new Set<string>();
      let remaining = resolved.value.amount.amount;
      let isUnknown = false;
      for (const payout of input.payouts) {
        const isInPeriod = isAfter(payout.paidOn, periodStart) && !isAfter(payout.paidOn, input.asOf);
        if (!isInPeriod || !ownerIds.has(payout.ownerId)) continue;
        const paid = convertForCoverage(payout.amount, { to: currency, rates: input.rates, ratesUsed });
        if (paid.ok) remaining = remaining.minus(paid.value);
        else isUnknown = true;
      }
      if (isUnknown) {
        undetermined.push(...owned.flatMap(({ draft }) => toUndetermined(draft, "missing_fx_rate")));
        continue;
      }
      const covered = owned.map(sumOrdinaryCovered);
      const available = roundMoney(createMoney(Decimal.max(remaining, 0), currency), { mode: "down" });
      if (Decimal.sum(ZERO, ...covered).lessThanOrEqualTo(available.amount)) {
        next.push(...owned);
        continue;
      }
      const targets = allocateMoney(available, covered);
      owned.forEach((unit, index) => {
        const target = targets[index]?.amount ?? ZERO;
        next.push({ ...unit, outcomes: limitOrdinaryCoverage(unit.outcomes, target) });
      });
    }
    units = next;
  }
  return ok({ units, undetermined });
}

/** Units of the same person together, keeping their order; a joint-account unit stands alone. */
function groupByOwner(units: readonly EvaluatedUnit[]): readonly (readonly EvaluatedUnit[])[] {
  const groups = new Map<string, EvaluatedUnit[]>();
  for (const unit of units) {
    const { ownerId } = unit.draft.key;
    const groupKey = ownerId === null ? toUnitKeyText(unit.draft.key) : JSON.stringify([ownerId]);
    groups.set(groupKey, [...(groups.get(groupKey) ?? []), unit]);
  }
  return [...groups.values()];
}

/** One line of the result before rounding: what a position contributes to one bucket. */
type Cell = { readonly positionId: string; readonly amount: Decimal };

/** Rounds a unit once: first its buckets, so they add up to its total, then each position's part. */
function toCoverageUnit(
  { draft, cap, outcomes, isNettingOrderAssumed }: EvaluatedUnit,
  currency: CurrencyCode,
  unknowns: readonly Unknown[],
): CoverageUnit {
  const buckets: {
    readonly name: "covered" | "netted" | UncoveredReason;
    readonly cells: readonly Cell[];
  }[] = [
    {
      name: "covered",
      cells: outcomes.map(({ item, covered }) => ({ positionId: item.positionId, amount: covered })),
    },
    {
      name: "netted",
      cells: outcomes.map(({ item, netted }) => ({ positionId: item.positionId, amount: netted })),
    },
    ...UNCOVERED_REASONS.map((reason) => ({
      name: reason,
      cells: [
        ...draft.ineligible.filter((part) => part.reason === reason),
        ...outcomes.map(({ item, uncovered }) => ({
          positionId: item.positionId,
          amount: uncovered.get(reason) ?? ZERO,
        })),
      ],
    })),
  ];
  const bucketAmounts = roundMoneyParts(
    buckets.map(({ cells }) => cells.reduce((sum, { amount }) => sum.plus(amount), ZERO)),
    currency,
  );

  const zero = createMoney("0", currency);
  const uncoveredByReason: { reason: UncoveredReason; amount: Money }[] = [];
  const partsByPosition = new Map<string, { covered: Money[]; netted: Money[]; uncovered: Money[] }>();
  let covered = zero;
  let netted = zero;
  buckets.forEach(({ name, cells }, index) => {
    const amount = bucketAmounts[index] ?? zero;
    const parts = allocateMoney(
      amount,
      cells.map((cell) => cell.amount),
    );
    cells.forEach(({ positionId }, cellIndex) => {
      const position = partsByPosition.get(positionId) ?? { covered: [], netted: [], uncovered: [] };
      partsByPosition.set(positionId, position);
      position[name === "covered" || name === "netted" ? name : "uncovered"].push(parts[cellIndex] ?? zero);
    });
    if (name === "covered") covered = amount;
    else if (name === "netted") netted = amount;
    else if (!amount.amount.isZero()) uncoveredByReason.push({ reason: name, amount });
  });

  const positions = [...partsByPosition]
    .sort(([a], [b]) => compareText(a, b))
    .map(([positionId, parts]): PositionCoverage => ({
      positionId,
      total: sumMoney([...parts.covered, ...parts.netted, ...parts.uncovered], currency),
      covered: sumMoney(parts.covered, currency),
      netted: sumMoney(parts.netted, currency),
      uncovered: sumMoney(parts.uncovered, currency),
    }));
  return {
    ...draft.key,
    cap,
    total: sumMoney(bucketAmounts, currency),
    covered,
    netted,
    uncovered: sumMoney(
      uncoveredByReason.map(({ amount }) => amount),
      currency,
    ),
    uncoveredByReason,
    positions,
    isNettingOrderAssumed,
    isComplete: !unknowns.some((unknown) => isAffectedBy(draft, unknown)),
  };
}
