// SPDX-License-Identifier: AGPL-3.0-only
import { type FixedRateTerms } from "@tego/core";

import { formatDecimal } from "../../i18n/format-decimal";
import { type DepositFormDefaults } from "./deposit-defaults";

/** Stored terms as the form's advanced fields show them, with percentages in the user's locale. */
export function toFormTerms(terms: FixedRateTerms, locale: string): DepositFormDefaults {
  const rule = terms.earlyRedemption;
  return {
    couponFrequency: terms.couponFrequency,
    dayCount: terms.dayCount,
    compounding: terms.compounding,
    businessDayConvention: terms.businessDayConvention,
    earlyRedemptionType: rule.type,
    penaltyDays: rule.type === "forfeit_interest_days" ? String(rule.days) : "",
    penaltyRatePercent: rule.type === "reduced_rate" ? formatDecimal(rule.rate.times(100), { locale }) : "",
    penaltyFractionPercent:
      rule.type === "forfeit_accrued_fraction" ? formatDecimal(rule.fraction.times(100), { locale }) : "",
  };
}
