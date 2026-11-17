// SPDX-License-Identifier: AGPL-3.0-only
import {
  type BusinessDayConvention,
  type CompoundingMethod,
  type CouponFrequency,
  type DayCountConvention,
} from "@tego/core";

/** Prefill for the advanced conditions; percentages as the form shows them. */
export type DepositFormDefaults = {
  readonly couponFrequency: CouponFrequency;
  readonly dayCount: DayCountConvention;
  readonly compounding: CompoundingMethod;
  readonly businessDayConvention: BusinessDayConvention;
  readonly earlyRedemptionType:
    "not_allowed" | "forfeit_interest_days" | "reduced_rate" | "forfeit_accrued_fraction";
  readonly penaltyDays: string;
  readonly penaltyRatePercent: string;
  readonly penaltyFractionPercent: string;
};

/**
 * Prefill for products without pack defaults (generic types, or institutions outside any pack): a single
 * payment at maturity, actual days over 365, simple interest, next business day, no early cancellation.
 * The form asks the user to check them against the certificate.
 */
export const GENERIC_DEPOSIT_DEFAULTS: DepositFormDefaults = {
  couponFrequency: "at_maturity",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  earlyRedemptionType: "not_allowed",
  penaltyDays: "",
  penaltyRatePercent: "",
  penaltyFractionPercent: "",
};

/** A fixed-rate product offered when adding a deposit: pack products first, then generic types. */
export type DepositProductOption = {
  /** `<core type>` or `<core type>:<local alias>`. */
  readonly value: string;
  readonly label: string;
  readonly group: "local" | "generic";
  /** The product's usual terms from its pack, if any. */
  readonly defaults: DepositFormDefaults | null;
};
