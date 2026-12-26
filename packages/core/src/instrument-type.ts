// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Generic instrument types known to the engine. Jurisdiction packs map local product names (e.g. a
 * country's name for a term deposit) to these types through instrument aliases. The engine only ever
 * sees the core type.
 */
export const INSTRUMENT_TYPES = [
  "time_deposit",
  "savings_account",
  "checking_account",
  "cooperative_deposit",
  "cash",
  "bank_senior_bond",
  "bank_subordinated_bond",
  "corporate_bond",
  "government_bond",
  "zero_coupon_bond",
  "investment_fund",
  "stock",
  "etf",
  "crypto",
  "real_estate",
  "valuable",
  "liability",
  "claim",
] as const;

/** One of {@link INSTRUMENT_TYPES}. */
export type InstrumentType = (typeof INSTRUMENT_TYPES)[number];

const instrumentTypeSet: ReadonlySet<string> = new Set(INSTRUMENT_TYPES);

/** Type guard: whether `value` is a core instrument type. */
export function isInstrumentType(value: string): value is InstrumentType {
  return instrumentTypeSet.has(value);
}

/**
 * Types that are money the issuer owes, so they stop earning and become a claim if it fails. The rest (fund
 * units, shares, crypto…) belong to the holder, wherever they're kept.
 */
const ISSUER_OBLIGATION_TYPES: ReadonlySet<InstrumentType> = new Set<InstrumentType>([
  "time_deposit",
  "savings_account",
  "checking_account",
  "cooperative_deposit",
  "cash",
  "bank_senior_bond",
  "bank_subordinated_bond",
  "corporate_bond",
  "government_bond",
  "zero_coupon_bond",
]);

/** Whether an instrument type is money its issuer owes. */
export function isIssuerObligation(type: InstrumentType): boolean {
  return ISSUER_OBLIGATION_TYPES.has(type);
}

/** Things the household owns that are kept at no institution, valued by whoever enters them (ADR-0037 §1). */
export const PHYSICAL_ASSET_TYPES = ["real_estate", "valuable"] as const satisfies readonly InstrumentType[];

/** Whether an instrument type is a thing, such as a house or a car, instead of money or an investment. */
export function isPhysicalAsset(type: InstrumentType): boolean {
  return PHYSICAL_ASSET_TYPES.some((candidate) => candidate === type);
}

/** Types that can be held as units with a price: shares, funds, coins (ADR-0037 §2). */
export const UNIT_INSTRUMENT_TYPES = [
  "stock",
  "etf",
  "investment_fund",
  "crypto",
] as const satisfies readonly InstrumentType[];

/** Types whose value can come from fixed-rate terms (a schedule of interest and principal, ADR-0019). */
export const FIXED_RATE_INSTRUMENT_TYPES = [
  "time_deposit",
  "cooperative_deposit",
  "bank_senior_bond",
  "bank_subordinated_bond",
  "corporate_bond",
  "government_bond",
  "zero_coupon_bond",
] as const satisfies readonly InstrumentType[];

/** Whether an instrument type can be valued from fixed-rate terms. */
export function isFixedRateInstrumentType(type: InstrumentType): boolean {
  return FIXED_RATE_INSTRUMENT_TYPES.some((candidate) => candidate === type);
}
