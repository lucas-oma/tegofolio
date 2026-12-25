// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { type Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import { type ExchangeRate } from "./fx";
import { type InstitutionType } from "./institution-type";
import { type InstrumentType } from "./instrument-type";
import {
  type DepositorExclusion,
  type DepositPurpose,
  type InsuranceScheme,
  type ParameterSeries,
  type SchemeVersion,
} from "./insurance-scheme";
import { type IsoDate } from "./iso-date";
import { type Money } from "./money";
import { type MissingParameterValueError, type ResolvedCap } from "./scheme-rules";

/*
 * Inputs and outputs of the coverage evaluator (ADR-0027). Ids are opaque strings, so callers without
 * stored entities (e.g. a calculator without sign-up) can use it too.
 */

/** The institution that owes or holds a position (ADR-0027 §3 says which one to pass). */
export type CoverageInstitution = {
  readonly institutionId: string;
  readonly type: InstitutionType;
  /** Id inside its jurisdiction pack, matched against the scheme's member overrides. */
  readonly packKey?: string | undefined;
  /** Shared by institutions of one group; used by schemes whose cap is per group. */
  readonly groupKey?: string | undefined;
};

/** An owner of an account, inside or outside the household. */
export type CoverageOwner = {
  readonly ownerId: string;
  /** Fraction owned. Only used by schemes that split `pro_rata_by_ownership`. */
  readonly shareFraction?: Decimal | undefined;
};

/** A position already valued on the evaluation date. Amounts share a currency and aren't negative. */
export type CoveragePosition = {
  readonly positionId: string;
  readonly accountId: string;
  readonly institution: CoverageInstitution;
  readonly instrumentType: InstrumentType;
  readonly owners: readonly CoverageOwner[];
  readonly principal: Money;
  readonly accruedInterest?: Money | undefined;
  /** Required by schemes that cover the market value. */
  readonly marketValue?: Money | undefined;
  readonly depositPurpose?: DepositPurpose | undefined;
  readonly ownershipCategory?: string | undefined;
};

/** Money owed to an institution. */
export type CoverageDebt = {
  readonly debtId: string;
  readonly accountId: string;
  readonly institution: CoverageInstitution;
  readonly owners: readonly CoverageOwner[];
  readonly amount: Money;
  /** The part past due, in the same currency. Absent when the debt is up to date. */
  readonly overdueAmount?: Money | undefined;
  readonly ownershipCategory?: string | undefined;
};

/** A person the scheme excludes at one institution (e.g. one of its directors). */
export type CoverageExclusion = {
  readonly ownerId: string;
  readonly institutionId: string;
  readonly exclusion: DepositorExclusion;
};

/** An insurance payout already received; it uses up limits over a period. */
export type CoveragePayout = { readonly ownerId: string; readonly paidOn: IsoDate; readonly amount: Money };

export type CoverageInput = {
  readonly scheme: InsuranceScheme;
  readonly parameterSeries: readonly ParameterSeries[];
  readonly asOf: IsoDate;
  /** Currency of the results when the scheme's cap is unlimited; otherwise the cap's currency is used. */
  readonly reportingCurrency: CurrencyCode;
  readonly positions: readonly CoveragePosition[];
  readonly debts: readonly CoverageDebt[];
  readonly exclusions: readonly CoverageExclusion[];
  readonly payouts: readonly CoveragePayout[];
  readonly rates: readonly ExchangeRate[];
};

/** Why an amount isn't covered. */
export const UNCOVERED_REASONS = [
  "institution_not_member",
  "instrument_type_not_covered",
  "excluded_party",
  "accrued_interest_not_covered",
  "over_sub_cap",
  "coinsurance",
  "over_cap",
  "over_global_limit",
] as const;
export type UncoveredReason = (typeof UNCOVERED_REASONS)[number];

/** Why the coverage of a position can't be worked out yet. */
export const UNDETERMINED_REASONS = [
  "missing_fx_rate",
  "missing_market_value",
  "missing_ownership_category",
  "missing_owner",
  "missing_ownership_share",
  "unassigned_debt",
] as const;
export type UndeterminedReason = (typeof UNDETERMINED_REASONS)[number];

/** covered + netted + uncovered = total, exactly, in whole minor units. */
export type CoverageAmounts = {
  readonly total: Money;
  readonly covered: Money;
  /** Used to pay off the person's debts with the institution. */
  readonly netted: Money;
  readonly uncovered: Money;
};

/** One position's part of a unit, allocated in proportion (for display). */
export type PositionCoverage = CoverageAmounts & { readonly positionId: string };

/** The result for one scope unit: usually a person at an institution. */
export type CoverageUnit = CoverageAmounts & {
  /** `null` when the unit is a joint account the scheme covers as a whole. */
  readonly ownerId: string | null;
  /** The institution, or its group when the scheme's cap is per group. */
  readonly institutionKey: string;
  readonly ownershipCategory: string | null;
  readonly accountId: string | null;
  readonly cap: ResolvedCap;
  readonly uncoveredByReason: readonly { readonly reason: UncoveredReason; readonly amount: Money }[];
  readonly positions: readonly PositionCoverage[];
  /** The order in which debts reduce deposits changed the result; the lower coverage is shown. */
  readonly isNettingOrderAssumed: boolean;
  /** `false` when some of the unit's positions are undetermined, so the amounts are partial. */
  readonly isComplete: boolean;
};

export type UndeterminedPosition = {
  readonly positionId: string;
  /** `null` when it affects every owner. */
  readonly ownerId: string | null;
  readonly reason: UndeterminedReason;
};

export type SchemeCoverage = {
  readonly schemeId: string;
  /** The rules applied, with their sources. */
  readonly version: SchemeVersion;
  readonly activeOverrideIds: readonly string[];
  readonly asOf: IsoDate;
  readonly currency: CurrencyCode;
  /** Sorted by owner, institution, category and account. */
  readonly units: readonly CoverageUnit[];
  readonly undetermined: readonly UndeterminedPosition[];
  readonly ratesUsed: readonly ExchangeRate[];
};

/** The scheme's data doesn't reach the evaluation date. */
export type MissingSchemeVersionError = DomainError<"missing_scheme_version">;
export type CoverageError = MissingSchemeVersionError | MissingParameterValueError;
