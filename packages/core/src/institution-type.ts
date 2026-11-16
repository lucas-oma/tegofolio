// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Generic kinds of financial institution. Local legal categories (e.g. a country's specific type of
 * finance company) map to one of these. Their translated names come from jurisdiction packs.
 */
export const INSTITUTION_TYPES = [
  "bank",
  "state_owned_bank",
  "finance_company",
  "housing_savings_and_loan",
  "savings_association",
  "cooperative",
  "broker",
  "e_money_issuer",
  "other",
] as const;

/** One of {@link INSTITUTION_TYPES}. */
export type InstitutionType = (typeof INSTITUTION_TYPES)[number];

const institutionTypeSet: ReadonlySet<string> = new Set(INSTITUTION_TYPES);

/** Type guard: whether `value` is a core institution type. */
export function isInstitutionType(value: string): value is InstitutionType {
  return institutionTypeSet.has(value);
}
