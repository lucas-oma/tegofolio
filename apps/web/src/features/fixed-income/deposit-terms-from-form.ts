// SPDX-License-Identifier: AGPL-3.0-only
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";

/** Value of a text field, or undefined when empty. */
export function readField(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/**
 * The terms typed in a form, with its numbers as plain decimals, still to be checked by the schema.
 * `undefined` if one isn't a number in the user's locale.
 */
export function readDepositTerms(
  formData: FormData,
  formatLocale: string,
): Record<string, unknown> | undefined {
  const decimals: Record<string, string> = {};
  for (const name of [
    "principalAmount",
    "annualRatePercent",
    "penaltyRatePercent",
    "penaltyFractionPercent",
  ]) {
    const raw = readField(formData, name);
    if (raw === undefined) continue;
    const parsed = parseLocalizedDecimal(raw, formatLocale);
    if (parsed === undefined) return undefined;
    decimals[name] = parsed;
  }
  return {
    principalAmount: decimals["principalAmount"],
    annualRatePercent: decimals["annualRatePercent"],
    startDate: readField(formData, "startDate"),
    maturityDate: readField(formData, "maturityDate"),
    couponFrequency: readField(formData, "couponFrequency"),
    dayCount: readField(formData, "dayCount"),
    compounding: readField(formData, "compounding"),
    businessDayConvention: readField(formData, "businessDayConvention"),
    earlyRedemption: {
      type: readField(formData, "earlyRedemptionType"),
      days: readField(formData, "penaltyDays"),
      ratePercent: decimals["penaltyRatePercent"],
      fractionPercent: decimals["penaltyFractionPercent"],
    },
  };
}
