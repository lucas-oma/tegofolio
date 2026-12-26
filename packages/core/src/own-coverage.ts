// SPDX-License-Identifier: AGPL-3.0-only
import { evaluateSchemeCoverage } from "./coverage";
import {
  type CoverageInstitution,
  type CoverageOwner,
  type CoveragePosition,
  type UndeterminedReason,
} from "./coverage-types";
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type ExchangeRate } from "./fx";
import { INSTITUTION_TYPES } from "./institution-type";
import { type InstrumentType } from "./instrument-type";
import {
  type CoinsuranceRule,
  type InsuranceScheme,
  type SchemeVersion,
  type SourceReference,
} from "./insurance-scheme";
import { type IsoDate } from "./iso-date";
import { createMoney, isZeroMoney, roundMoney, subtractMoney, type Money } from "./money";
import { getSchemeVersionAt } from "./scheme-rules";

/** What a household says about protection no jurisdiction pack knows about (ADR-0030 §2). */
export type OwnCoverageTerms = {
  readonly name: string;
  readonly guarantorName: string | undefined;
  readonly currency: CurrencyCode;
  /** `undefined` covers everything. */
  readonly cap: Money | undefined;
  /** Fraction covered, in (0, 1]. */
  readonly coveredRatio: Decimal;
  readonly scope: "per_person_per_institution" | "per_account";
  readonly coversInterest: boolean;
  readonly instrumentTypes: readonly InstrumentType[];
  readonly effectiveFrom: IsoDate;
  readonly effectiveTo: IsoDate | undefined;
  readonly source: SourceReference;
};

/** Writes the terms as a complete scheme; what a household isn't asked takes its neutral value. */
export function buildOwnScheme(id: string, terms: OwnCoverageTerms): InsuranceScheme {
  const { cap, coveredRatio, source } = terms;
  if (cap !== undefined && cap.currency !== terms.currency) {
    throw new RangeError("The limit must be in the coverage's currency");
  }
  const coinsurance: CoinsuranceRule = { ratio: coveredRatio, appliesTo: "eligible_balance" };
  const rules = {
    cap: cap === undefined ? { type: "unlimited" } : { type: "fixed", amount: cap },
    ...(coveredRatio.equals(1) ? {} : { coinsurance }),
    scope: terms.scope,
    aggregation: "sum_all_eligible",
    debtNetting: "none",
    coveredBase: terms.coversInterest ? "principal_plus_accrued" : "principal_only",
    jointAccounts: { method: "equal_shares" },
    coveredInstrumentTypes: terms.instrumentTypes,
    excludedInstrumentTypes: [],
    excludedParties: [],
    fullCoverageExceptions: [],
    payoutCurrency: "scheme_currency",
    resolutionMechanisms: ["cash_payout"],
    // Where it applies is decided by its assignments, not by membership.
    memberInstitutionTypes: INSTITUTION_TYPES,
    memberOverrides: [],
  } satisfies Omit<SchemeVersion, "effectiveFrom" | "effectiveTo" | "sources">;
  return {
    id,
    jurisdiction: "",
    name: terms.name,
    law: "",
    administrator: terms.guarantorName ?? "",
    source,
    overrides: [],
    versions: [
      {
        ...rules,
        effectiveFrom: terms.effectiveFrom,
        effectiveTo: terms.effectiveTo,
        // One statement by the household backs every rule.
        sources: Object.fromEntries(Object.keys(rules).map((rule) => [rule, source])),
      },
    ],
  };
}

/** A household's own coverage and where it applies: whole institutions, single accounts, or both. */
export type OwnCoverage = {
  readonly scheme: InsuranceScheme;
  /** Currency of its limit, or of its results without one. */
  readonly currency: CurrencyCode;
  readonly institutionIds: ReadonlySet<string>;
  readonly accountIds: ReadonlySet<string>;
};

/** Part of a position that official coverage leaves out: a person's, or a joint account's as a whole. */
export type UncoveredPart = {
  readonly partId: string;
  readonly accountId: string;
  readonly institution: CoverageInstitution;
  readonly instrumentType: InstrumentType;
  readonly owners: readonly CoverageOwner[];
  readonly amount: Money;
  /** The part's interest, in the same currency, covered or not. */
  readonly accruedInterest: Money;
};

export type OwnCoveredPart = {
  readonly partId: string;
  /** What each coverage takes, in the part's currency and in the order they apply. Zeros are left out. */
  readonly covered: readonly { readonly schemeId: string; readonly amount: Money }[];
  readonly uncovered: Money;
};

export type OwnCoverageResult = {
  readonly parts: readonly OwnCoveredPart[];
  /** A coverage that couldn't be applied to a part. Its amount stays uncovered. */
  readonly undetermined: readonly {
    readonly partId: string;
    readonly schemeId: string;
    readonly reason: UndeterminedReason;
  }[];
  readonly ratesUsed: readonly ExchangeRate[];
};

/**
 * Applies a household's own coverage to what official coverage leaves out (ADR-0030 §1). Each one, in order, takes
 * from what the previous ones left, so nothing is covered twice and official amounts never change. One that isn't
 * in force on `asOf` takes nothing.
 *
 * When interest isn't covered, all of a part's interest is taken to be in what's left out: it's not known which
 * part official coverage paid for, and this never overstates the result.
 */
export function evaluateOwnCoverage(options: {
  readonly coverages: readonly OwnCoverage[];
  readonly parts: readonly UncoveredPart[];
  readonly asOf: IsoDate;
  readonly rates: readonly ExchangeRate[];
}): OwnCoverageResult {
  const { coverages, parts, asOf, rates } = options;
  const undetermined: OwnCoverageResult["undetermined"][number][] = [];
  const ratesUsed = new Set<ExchangeRate>();
  let results: readonly OwnCoveredPart[] = parts.map(({ partId, amount }) => ({
    partId,
    covered: [],
    uncovered: amount,
  }));

  for (const { scheme, currency, institutionIds, accountIds } of coverages) {
    const version = getSchemeVersionAt(scheme, asOf);
    if (version === undefined) continue;
    const positions = parts.flatMap((part, index): CoveragePosition[] => {
      const left = results[index]?.uncovered;
      const isAssigned = institutionIds.has(part.institution.institutionId) || accountIds.has(part.accountId);
      if (left === undefined || !isAssigned || isZeroMoney(left)) return [];
      const interest = createMoney(Decimal.min(part.accruedInterest.amount, left.amount), left.currency);
      const { partId, accountId, instrumentType } = part;
      // Parts of a shared account come split by person, and one account can hold several issuers' products; a
      // limit per account is still one for all of them.
      const isPerAccount = version.scope === "per_account";
      const owners = isPerAccount ? [{ ownerId: accountId }] : part.owners;
      const institution = isPerAccount ? { ...part.institution, institutionId: accountId } : part.institution;
      const principal = subtractMoney(left, interest);
      return [
        {
          positionId: partId,
          accountId,
          institution,
          instrumentType,
          owners,
          principal,
          accruedInterest: interest,
        },
      ];
    });
    const evaluated = evaluateSchemeCoverage({
      scheme,
      parameterSeries: [],
      asOf,
      reportingCurrency: currency,
      positions,
      debts: [],
      exclusions: [],
      payouts: [],
      rates,
    });
    // Its limit is an amount, so it can't lack a parameter value, and its version was just checked.
    if (!evaluated.ok) continue;
    const { units, undetermined: unknown } = evaluated.value;
    undetermined.push(
      ...unknown.map(({ positionId, reason }) => ({ partId: positionId, schemeId: scheme.id, reason })),
    );
    for (const rate of evaluated.value.ratesUsed) ratesUsed.add(rate);

    const lines = units.flatMap((unit) => unit.positions);
    results = results.map((result) => {
      const own = lines.filter(({ positionId }) => positionId === result.partId);
      const amount = toPartAmount(own, result.uncovered);
      if (isZeroMoney(amount)) return result;
      return {
        ...result,
        covered: [...result.covered, { schemeId: scheme.id, amount }],
        uncovered: subtractMoney(result.uncovered, amount),
      };
    });
  }
  return { parts: results, undetermined, ratesUsed: rates.filter((rate) => ratesUsed.has(rate)) };
}

/** What a coverage takes of `left`, in its currency, rounded down when it had to be converted. */
function toPartAmount(
  lines: readonly { readonly covered: Money; readonly total: Money }[],
  left: Money,
): Money {
  const sum = (amounts: readonly Money[]): Decimal => Decimal.sum(0, ...amounts.map(({ amount }) => amount));
  const covered = sum(lines.map((line) => line.covered));
  const total = sum(lines.map((line) => line.total));
  if (total.isZero()) return createMoney("0", left.currency);
  if (lines[0]?.covered.currency === left.currency) {
    return createMoney(Decimal.min(covered, left.amount), left.currency);
  }
  if (covered.equals(total)) return left;
  return roundMoney(createMoney(left.amount.times(covered).dividedBy(total), left.currency), {
    mode: "down",
  });
}
