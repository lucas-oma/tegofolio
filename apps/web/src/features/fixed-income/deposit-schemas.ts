// SPDX-License-Identifier: AGPL-3.0-only
import {
  BUSINESS_DAY_CONVENTIONS,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  DAY_COUNT_CONVENTIONS,
  FIXED_RATE_INSTRUMENT_TYPES,
  isCurrencyCode,
  type CurrencyCode,
} from "@tego/core";
import { z } from "zod";

/** Decimal written as text, already normalized from the user's locale ("100000000", "9.5"). */
const decimalText = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/);
const percentText = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,6})?$/);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Early-redemption rule as typed in the form; percentages are converted to fractions by the service. */
export const earlyRedemptionInputSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("not_allowed") }),
  z.object({ type: z.literal("forfeit_interest_days"), days: z.coerce.number().int().min(1).max(3660) }),
  z.object({ type: z.literal("reduced_rate"), ratePercent: percentText }),
  z.object({ type: z.literal("forfeit_accrued_fraction"), fractionPercent: percentText }),
]);

/** The terms of a deposit or bond, as typed in a form. */
export const depositTermsInputSchema = z.object({
  principalAmount: decimalText,
  /** Nominal annual rate typed as a percentage ("9.5"). */
  annualRatePercent: percentText,
  startDate: isoDate,
  maturityDate: isoDate,
  couponFrequency: z.enum(COUPON_FREQUENCIES),
  dayCount: z.enum(DAY_COUNT_CONVENTIONS),
  compounding: z.enum(COMPOUNDING_METHODS),
  businessDayConvention: z.enum(BUSINESS_DAY_CONVENTIONS),
  earlyRedemption: earlyRedemptionInputSchema,
});
export type DepositTermsInput = z.infer<typeof depositTermsInputSchema>;

/** Input to add a fixed-rate deposit or bond with its full terms (ADR-0019, ADR-0021). */
export const addDepositInputSchema = depositTermsInputSchema.extend({
  accountId: z.uuid(),
  instrumentType: z.enum(FIXED_RATE_INSTRUMENT_TYPES),
  aliasKey: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .optional(),
  name: z.string().trim().min(1).max(120),
  /** Who owes it, when it isn't the account's institution. */
  issuerInstitutionId: z.uuid().optional(),
  currency: z
    .string()
    .refine((value): value is CurrencyCode => isCurrencyCode(value), { message: "invalid_currency" }),
});
export type AddDepositInput = z.infer<typeof addDepositInputSchema>;

/** Input to correct the terms of a deposit already added (ADR-0031). */
export const correctDepositTermsInputSchema = depositTermsInputSchema.extend({ positionId: z.uuid() });
export type CorrectDepositTermsInput = z.infer<typeof correctDepositTermsInputSchema>;
