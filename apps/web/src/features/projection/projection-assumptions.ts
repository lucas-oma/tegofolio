// SPDX-License-Identifier: AGPL-3.0-only
import { createRate, Decimal, fromPercent, type CurrencyCode, type ProjectionAssumptions } from "@tego/core";

import { parseAmount } from "../../i18n/parse-amount";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";

/** The assumptions exactly as typed. */
export type AssumptionDraft = {
  readonly annualReturn: string;
  readonly monthlySaving: string;
  readonly propertyChange: string;
  readonly inflation: string;
};
export type AssumptionField = keyof AssumptionDraft;

const MAX_PERCENT = 100;

/** A yearly percentage as typed, `-2,5` included: `undefined` when empty. It has to be between −100 and 100. */
export function parsePercent(text: string, formatLocale: string) {
  const typed = text.trim();
  if (typed === "") return undefined;
  const isNegative = /^[-−]/.test(typed);
  const plain = parseLocalizedDecimal(isNegative ? typed.slice(1) : typed, formatLocale);
  if (plain === undefined || new Decimal(plain).greaterThanOrEqualTo(MAX_PERCENT)) return "invalid";
  return fromPercent(isNegative ? new Decimal(plain).negated() : plain);
}

export const DEFAULT_TERM_MONTHS = 12;
const MAX_TERM_MONTHS = 120;

/** How long a renewal lasts, as typed: whole months, from 1 to 10 years. A year when empty. */
export function parseTermMonths(text: string): number | "invalid" {
  const typed = text.trim();
  if (typed === "") return DEFAULT_TERM_MONTHS;
  const months = /^\d{1,3}$/.test(typed) ? Number(typed) : 0;
  return months >= 1 && months <= MAX_TERM_MONTHS ? months : "invalid";
}

/** What was typed, ready to use: an empty field is zero, and so is an invalid one, which is named. */
export function parseAssumptions(
  draft: AssumptionDraft,
  options: { readonly currency: CurrencyCode; readonly formatLocale: string },
): { readonly assumptions: ProjectionAssumptions; readonly invalid: ReadonlySet<AssumptionField> } {
  const { currency, formatLocale } = options;
  const invalid = new Set<AssumptionField>();
  const percent = (field: Exclude<AssumptionField, "monthlySaving">) => {
    const parsed = parsePercent(draft[field], formatLocale);
    if (parsed !== "invalid") return parsed;
    invalid.add(field);
    return undefined;
  };
  const saving = parseAmount(draft.monthlySaving, currency, formatLocale);
  if (saving === "invalid") invalid.add("monthlySaving");
  return {
    assumptions: {
      annualReturn: percent("annualReturn") ?? createRate("0"),
      propertyChange: percent("propertyChange") ?? createRate("0"),
      monthlySaving: saving === undefined || saving === "invalid" ? new Decimal(0) : saving.amount,
      inflation: percent("inflation"),
    },
    invalid,
  };
}
