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
