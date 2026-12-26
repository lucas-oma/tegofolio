// SPDX-License-Identifier: AGPL-3.0-only
/*
 * The evaluation shared by the household's coverage and the public calculator (ADR-0034). It runs in the
 * browser too, so nothing here may import server code or the database.
 */
import {
  evaluateSchemeCoverage,
  findSchemeForPosition,
  getParameterValueAt,
  getSchemeVersionAt,
  ok,
  takeCoverageUnitFraction,
  type CoverageAmounts,
  type CoverageDebt,
  type CoverageError,
  type CoverageExclusion,
  type CoveragePosition,
  type CoverageUnit,
  type CurrencyCode,
  type Decimal,
  type ExchangeRate,
  type InsuranceScheme,
  type IsoDate,
  type ParameterSeries,
  type ParameterValue,
  type Result,
  type SchemeCoverage,
  type SchemeVersion,
  type SupervisedInstitution,
} from "@tego/core";
import { type InsuranceRules, type StoredInsuranceScheme } from "@tego/jurisdictions-schema";

/** The rules behind the numbers, so every one can be traced to its source. */
export type AppliedScheme = Pick<SchemeCoverage, "version" | "activeOverrideIds"> &
  Pick<StoredInsuranceScheme, "scheme"> & {
    readonly rulesHash: string;
    /** The value a cap set as a multiple comes from (e.g. a minimum wage). */
    readonly capParameter: ParameterValue | undefined;
  };

/** What one scheme answers for on one date. */
export type CoverageGroup = {
  readonly asOf: IsoDate;
  readonly stored: StoredInsuranceScheme;
  readonly positions: readonly CoveragePosition[];
  readonly debts: readonly CoverageDebt[];
};

/** A unit, reduced to the part that belongs to whoever is asking. */
export type EvaluatedUnit = CoverageUnit & {
  /**
   * The amounts if only overdue debts were deducted. Given when the scheme's source hasn't confirmed that all
   * debts are, and more money would be left uncovered.
   */
  readonly ifOnlyOverdueNetted: CoverageAmounts | undefined;
};

export type GroupEvaluation = {
  /** The evaluator's own result, with whole units. */
  readonly coverage: SchemeCoverage;
  readonly applied: AppliedScheme;
  readonly units: readonly EvaluatedUnit[];
};

/** Applies a scheme to a group, and again with only overdue debts deducted while that's in doubt. */
export function evaluateSchemeGroup(options: {
  readonly group: CoverageGroup;
  readonly parameterSeries: readonly ParameterSeries[];
  readonly exclusions: readonly CoverageExclusion[];
  readonly rates: readonly ExchangeRate[];
  /** The part of a unit to report, from 0 to 1. */
  readonly getUnitFraction: (unit: CoverageUnit) => Decimal;
}): Result<GroupEvaluation, CoverageError> {
  const { group, parameterSeries, getUnitFraction } = options;
  const { scheme, currency, rulesHashByEffectiveFrom } = group.stored;
  const input = {
    scheme,
    parameterSeries,
    asOf: group.asOf,
    reportingCurrency: currency,
    positions: group.positions,
    debts: group.debts,
    exclusions: options.exclusions,
    payouts: [],
    rates: options.rates,
  };
  const coverage = evaluateSchemeCoverage(input);
  if (!coverage.ok) return coverage;
  const { version, activeOverrideIds } = coverage.value;
  const alternative =
    group.debts.length > 0 && isAllDebtNettingUnconfirmed(version)
      ? evaluateSchemeCoverage({ ...input, scheme: nettingOnlyOverdueDebts(scheme) })
      : undefined;
  const alternativeUnits = new Map(
    alternative?.ok === true ? alternative.value.units.map((unit) => [toUnitKey(unit), unit]) : [],
  );
  const takePart = (unit: CoverageUnit): CoverageUnit =>
    takeCoverageUnitFraction(unit, getUnitFraction(unit));
  const findWorseAlternative = (unit: CoverageUnit): CoverageAmounts | undefined => {
    const other = alternativeUnits.get(toUnitKey(unit));
    return other?.uncovered.amount.greaterThan(unit.uncovered.amount) === true ? takePart(other) : undefined;
  };
  return ok({
    coverage: coverage.value,
    applied: {
      scheme,
      version,
      activeOverrideIds,
      rulesHash: rulesHashByEffectiveFrom.get(version.effectiveFrom) ?? "",
      capParameter: findCapParameter(version, parameterSeries, group.asOf),
    },
    units: coverage.value.units.map((unit) => ({
      ...takePart(unit),
      ifOnlyOverdueNetted: findWorseAlternative(unit),
    })),
  });
}

/** The official value behind a cap set as a multiple, if the version's cap is one. */
export function findCapParameter(
  version: SchemeVersion,
  parameterSeries: readonly ParameterSeries[],
  asOf: IsoDate,
): ParameterValue | undefined {
  return version.cap.type === "parameter_multiple"
    ? getParameterValueAt(parameterSeries, version.cap.parameterSeriesId, asOf)
    : undefined;
}

/** The ownership categories to choose from at an institution; empty when its scheme doesn't use them. */
export function listOwnershipCategoryIds(options: {
  readonly rules: InsuranceRules;
  readonly institutions: readonly SupervisedInstitution[];
  readonly asOf: IsoDate;
}): readonly string[] {
  const ids = options.institutions.flatMap((institution) => {
    const assignment = findSchemeForPosition({
      schemes: options.rules.schemes.map(({ scheme }) => scheme),
      asOf: options.asOf,
      instrumentType: "savings_account",
      issuer: institution,
      holder: institution,
    });
    if (assignment?.isMember !== true) return [];
    const version = getSchemeVersionAt(assignment.scheme, options.asOf);
    return version?.scope === "per_person_per_ownership_category"
      ? (version.ownershipCategories ?? []).map(({ id }) => id)
      : [];
  });
  return [...new Set(ids)];
}

/** The rules of a version whose source still has an open question. */
export function listUnverifiedRules(sources: SchemeVersion["sources"]): readonly string[] {
  return Object.entries(sources).flatMap(([rule, source]) => (source.todoVerify === undefined ? [] : [rule]));
}

/** Tells apart one scheme's rules on different dates. */
export const toAppliedSchemeKey = ({
  scheme,
  version,
  capParameter,
}: Pick<AppliedScheme, "scheme" | "version" | "capParameter">): string =>
  [scheme.id, version.effectiveFrom, capParameter?.effectiveFrom ?? ""].join("/");

/** The currencies a group needs a rate for. */
export function listForeignCurrencies(group: CoverageGroup): readonly CurrencyCode[] {
  const currencies = [
    ...group.positions.map(({ principal }) => principal.currency),
    ...group.debts.map(({ amount }) => amount.currency),
  ];
  return [...new Set(currencies)].filter((currency) => currency !== group.stored.currency);
}

/** Whether a version deducts every debt but its source still has to confirm it. */
function isAllDebtNettingUnconfirmed(version: SchemeVersion): boolean {
  return version.debtNetting === "all" && version.sources["debtNetting"]?.todoVerify !== undefined;
}

/** The scheme as it would be if only overdue debts were deducted. */
function nettingOnlyOverdueDebts(scheme: InsuranceScheme): InsuranceScheme {
  return {
    ...scheme,
    versions: scheme.versions.map((version) => ({ ...version, debtNetting: "overdue" })),
  };
}

const toUnitKey = ({ ownerId, institutionKey, ownershipCategory, accountId }: CoverageUnit): string =>
  JSON.stringify([ownerId, institutionKey, ownershipCategory, accountId]);
