// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { type Decimal } from "./decimal";
import { type InstitutionType } from "./institution-type";
import { type InstrumentType } from "./instrument-type";
import { type IsoDate } from "./iso-date";
import { type Money } from "./money";

/*
 * Generic deposit-insurance scheme model. Every country's rules are expressed with these dimensions as
 * data in a jurisdiction pack. No country appears here. See ADR-0007.
 *
 * Optional properties are typed `?: T | undefined` because they're produced by schema validation.
 */

/** Unit the cap applies to. */
export const COVERAGE_SCOPES = [
  "per_person_per_institution",
  "per_person_per_group",
  "per_person_per_ownership_category",
  "per_account",
] as const;
export type CoverageScope = (typeof COVERAGE_SCOPES)[number];

/** How eligible balances of the same person within a scope are combined. */
export const AGGREGATION_METHODS = ["sum_all_eligible"] as const;
export type AggregationMethod = (typeof AGGREGATION_METHODS)[number];

/** Which part of a balance counts toward coverage. */
export const COVERED_BASES = ["principal_only", "principal_plus_accrued", "market_value"] as const;
export type CoveredBase = (typeof COVERED_BASES)[number];

/** How the scheme splits a jointly held account among its holders for coverage purposes. */
export const JOINT_ACCOUNT_METHODS = [
  "equal_shares",
  "pro_rata_by_ownership",
  "per_account",
  "first_holder",
] as const;
export type JointAccountMethod = (typeof JOINT_ACCOUNT_METHODS)[number];

/**
 * Which of a depositor's debts with the institution are deducted from their deposits before the cap:
 * - `none`: no debts; they're still owed in full.
 * - `overdue`: only what's past due.
 * - `all`: every debt, as if it were all due.
 */
export const DEBT_NETTING_RULES = ["none", "overdue", "all"] as const;
export type DebtNettingRule = (typeof DEBT_NETTING_RULES)[number];

/** Currency of insurance payouts. */
export const PAYOUT_CURRENCY_RULES = ["deposit_currency", "scheme_currency"] as const;
export type PayoutCurrencyRule = (typeof PAYOUT_CURRENCY_RULES)[number];

/** Order in which payouts are made when the fund can't pay everyone in full at once. */
export const PAYOUT_ORDERINGS = ["linear_increment", "pro_rata", "first_come"] as const;
export type PayoutOrdering = (typeof PAYOUT_ORDERINGS)[number];

/** Ways a failed institution can be resolved. */
export const RESOLUTION_MECHANISMS = ["transfer_to_acquirer", "cash_payout"] as const;
export type ResolutionMechanism = (typeof RESOLUTION_MECHANISMS)[number];

/** Depositors whose deposits a scheme excludes from coverage. */
export const DEPOSITOR_EXCLUSIONS = [
  "managers_and_directors",
  "related_parties",
  "controlling_shareholders",
  "simulated_or_fraudulent",
] as const;
export type DepositorExclusion = (typeof DEPOSITOR_EXCLUSIONS)[number];

/** Deposit purposes some schemes cover in full, regardless of the cap. */
export const DEPOSIT_PURPOSES = ["foreign_trade_guarantee", "judicial_deposit"] as const;
export type DepositPurpose = (typeof DEPOSIT_PURPOSES)[number];

/** Date whose FX rate converts a foreign-currency balance into the cap currency. */
export const FX_CONVERSION_DATES = ["resolution_date", "payout_date"] as const;
export type FxConversionDate = (typeof FX_CONVERSION_DATES)[number];

/**
 * What a co-insurance ratio applies to:
 * - `eligible_balance`: covered = min(ratio × balance, cap), e.g. "90% of the balance, up to the cap".
 * - `capped_amount`: covered = ratio × min(balance, cap), e.g. "90% of the first X".
 */
export const COINSURANCE_BASES = ["eligible_balance", "capped_amount"] as const;
export type CoinsuranceBase = (typeof COINSURANCE_BASES)[number];

/** Kinds of time-bounded scheme overrides (e.g. an emergency declaration of full coverage). */
export const SCHEME_OVERRIDE_TYPES = ["full_coverage", "cap_override"] as const;
export type SchemeOverrideType = (typeof SCHEME_OVERRIDE_TYPES)[number];

/**
 * Where a rule value comes from: a document committed in the pack's `legal/` folder and/or a URL, plus
 * the article. `todoVerify` holds the open question when the value isn't confirmed yet. Every such
 * marker is listed in `docs/verification.md`.
 */
export type SourceReference = {
  readonly document?: string | undefined;
  readonly url?: string | undefined;
  readonly article?: string | undefined;
  readonly note?: string | undefined;
  readonly todoVerify?: string | undefined;
};

/**
 * A coverage cap: a fixed amount, a multiple of an effective-dated parameter series, or `unlimited` for
 * guarantees that cover eligible balances in full (e.g. a State guarantee of a public bank, ADR-0017).
 */
export type CapRule =
  | { readonly type: "fixed"; readonly amount: Money }
  | { readonly type: "unlimited" }
  | {
      readonly type: "parameter_multiple";
      /** Plain decimal factor (e.g. `75` minimum wages). */
      readonly multiplier: Decimal;
      readonly parameterSeriesId: string;
      readonly currency: CurrencyCode;
    };

/** A separate cap for an ownership category (single, joint, retirement…). */
export type OwnershipCategoryRule = { readonly id: string; readonly cap: CapRule };

/** A cap on a subset of instrument types inside the overall cap (e.g. a lower limit for cash). */
export type SubCapRule = {
  readonly id: string;
  readonly instrumentTypes: readonly InstrumentType[];
  readonly cap: CapRule;
};

/** A limit per person across all institutions over a rolling period. */
export type GlobalLimitRule = { readonly id: string; readonly cap: CapRule; readonly periodMonths: number };

/** The scheme covers only a fraction of the balance (co-insurance). */
export type CoinsuranceRule = {
  /** Fraction covered, in (0, 1] (e.g. `0.9` for 90%). */
  readonly ratio: Decimal;
  readonly appliesTo: CoinsuranceBase;
};

/** How foreign-currency balances are converted to the cap currency. */
export type CapFxConversionRule = { readonly rateSource: string; readonly at: FxConversionDate };

/** Explicit membership decision for one institution, overriding `memberInstitutionTypes`. */
export type MemberOverride = { readonly institutionId: string; readonly isMember: boolean };

/**
 * The complete rules of a scheme during one period. Versions never inherit from each other: each one
 * restates every rule, so any version can be audited on its own.
 */
export type SchemeVersion = {
  readonly effectiveFrom: IsoDate;
  /** Inclusive last day. Absent while the version is current. */
  readonly effectiveTo?: IsoDate | undefined;
  readonly cap: CapRule;
  /** Absent means the scheme covers 100% of the balance up to the cap. */
  readonly coinsurance?: CoinsuranceRule | undefined;
  readonly scope: CoverageScope;
  readonly aggregation: AggregationMethod;
  readonly debtNetting: DebtNettingRule;
  readonly coveredBase: CoveredBase;
  readonly jointAccounts: { readonly method: JointAccountMethod };
  readonly ownershipCategories?: readonly OwnershipCategoryRule[] | undefined;
  readonly coveredInstrumentTypes: readonly InstrumentType[];
  readonly excludedInstrumentTypes: readonly InstrumentType[];
  readonly subCaps?: readonly SubCapRule[] | undefined;
  readonly excludedParties: readonly DepositorExclusion[];
  readonly fullCoverageExceptions: readonly DepositPurpose[];
  readonly globalLimits?: readonly GlobalLimitRule[] | undefined;
  readonly payoutCurrency: PayoutCurrencyRule;
  readonly capFxConversion?: CapFxConversionRule | undefined;
  /** Calendar days from the resolution date to pay or transfer the covered deposits. */
  readonly payoutDeadlineDays?: number | undefined;
  /** Calendar days the authority can add to the deadline. */
  readonly payoutDeadlineExtensionDays?: number | undefined;
  readonly resolutionMechanisms: readonly ResolutionMechanism[];
  readonly payoutOrdering?: PayoutOrdering | undefined;
  readonly memberInstitutionTypes: readonly InstitutionType[];
  readonly memberOverrides: readonly MemberOverride[];
  /** Source of every rule above, keyed by rule name (`cap`, `debtNetting`, …). */
  readonly sources: Readonly<Record<string, SourceReference>>;
};

/** A time-bounded change to a scheme (e.g. a declared emergency raising coverage to 100%). */
export type SchemeOverride = {
  readonly id: string;
  readonly type: SchemeOverrideType;
  readonly effectiveFrom: IsoDate;
  readonly effectiveTo?: IsoDate | undefined;
  /** Required for `cap_override`. */
  readonly cap?: CapRule | undefined;
  readonly excludedParties: readonly DepositorExclusion[];
  readonly source: SourceReference;
};

/** A deposit-insurance (or investor-protection) scheme, with its full version history. */
export type InsuranceScheme = {
  /** `UPPERCASE-COUNTRY-ACRONYM`, e.g. a two-letter country code followed by the scheme acronym. */
  readonly id: string;
  /** Lowercase ISO 3166-1 alpha-2 code of the jurisdiction pack. */
  readonly jurisdiction: string;
  /** Official name, as data (it may be in the local language). */
  readonly name: string;
  readonly law: string;
  readonly administrator: string;
  readonly source: SourceReference;
  /** Sorted by `effectiveFrom`, without overlaps. */
  readonly versions: readonly SchemeVersion[];
  readonly overrides: readonly SchemeOverride[];
};

/** One effective-dated value of a parameter series. */
export type ParameterValue = {
  readonly effectiveFrom: IsoDate;
  readonly effectiveTo?: IsoDate | undefined;
  readonly amount: Money;
  readonly source: SourceReference;
};

/** An effective-dated series used by cap formulas (e.g. a statutory minimum wage). */
export type ParameterSeries = {
  /** `snake_case` id, unique across all packs. */
  readonly id: string;
  readonly jurisdiction: string;
  readonly description: string;
  readonly currency: CurrencyCode;
  /** Sorted by `effectiveFrom`, without overlaps. */
  readonly values: readonly ParameterValue[];
};
