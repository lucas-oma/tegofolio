// SPDX-License-Identifier: AGPL-3.0-only
import {
  BUSINESS_DAY_CONVENTIONS,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  createMoney,
  createRate,
  DAY_COUNT_CONVENTIONS,
  err,
  ok,
  type CurrencyCode,
  type Decimal,
  type DomainError,
  type FixedRateTerms,
  type Result,
} from "@tego/core";
import {
  decimalStringSchema,
  isoDateSchema,
  jurisdictionCodeSchema,
  snakeCaseIdSchema,
} from "@tego/jurisdictions-schema";
import { z } from "zod";

/*
 * Stored shape of `instruments.terms` for fixed-rate instruments (ADR-0019), schema version 1. Amounts and
 * rates are decimal strings; the currency is the instrument's `currency` column, not repeated here.
 */

/** Annual rate as a fraction; above −100% (negative rates exist). */
const rateSchema = decimalStringSchema.refine((rate: Decimal) => rate.greaterThan(-1), {
  message: "A rate must be above -1 (−100%)",
});

const earlyRedemptionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("not_allowed") }),
  z.strictObject({ type: z.literal("forfeit_interest_days"), days: z.number().int().min(1).max(3660) }),
  z.strictObject({ type: z.literal("reduced_rate"), rate: rateSchema }),
  z.strictObject({
    type: z.literal("forfeit_accrued_fraction"),
    fraction: decimalStringSchema.refine(
      (fraction: Decimal) => fraction.greaterThanOrEqualTo(0) && fraction.lessThanOrEqualTo(1),
      {
        message: "A fraction must be between 0 and 1",
      },
    ),
  }),
]);

/** Which pack calendar decides business days; `null` when every day counts (no adjustment). */
const calendarReferenceSchema = z.strictObject({
  jurisdictionCode: jurisdictionCodeSchema,
  calendarKey: snakeCaseIdSchema,
});
export type CalendarReference = z.output<typeof calendarReferenceSchema>;

export const storedFixedRateTermsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  principal: decimalStringSchema.refine((amount: Decimal) => amount.greaterThan(0), {
    message: "Principal must be positive",
  }),
  rate: rateSchema,
  startDate: isoDateSchema,
  maturityDate: isoDateSchema,
  couponFrequency: z.enum(COUPON_FREQUENCIES),
  dayCount: z.enum(DAY_COUNT_CONVENTIONS),
  compounding: z.enum(COMPOUNDING_METHODS),
  businessDayConvention: z.enum(BUSINESS_DAY_CONVENTIONS),
  calendar: calendarReferenceSchema.nullable(),
  earlyRedemption: earlyRedemptionSchema,
});

export type StoredTermsError = DomainError<"invalid_stored_terms"> & {
  readonly details: { readonly issues: string[] };
};

/** Parses stored terms into engine terms plus the calendar they use. */
export function parseFixedRateTerms(
  stored: unknown,
  currency: CurrencyCode,
): Result<{ readonly terms: FixedRateTerms; readonly calendar: CalendarReference | null }, StoredTermsError> {
  const parsed = storedFixedRateTermsSchema.safeParse(stored);
  if (!parsed.success) {
    return err({
      code: "invalid_stored_terms",
      details: { issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) },
    });
  }
  const { principal, rate, earlyRedemption, calendar, schemaVersion: _version, ...rest } = parsed.data;
  return ok({
    calendar,
    terms: {
      ...rest,
      principal: createMoney(principal, currency),
      rate: createRate(rate),
      earlyRedemption:
        earlyRedemption.type === "reduced_rate"
          ? { type: "reduced_rate", rate: createRate(earlyRedemption.rate) }
          : earlyRedemption,
    },
  });
}

/** The JSON stored in `instruments.terms` for engine terms. */
export function serializeFixedRateTerms(
  terms: FixedRateTerms,
  calendar: CalendarReference | null,
): z.input<typeof storedFixedRateTermsSchema> {
  const rule = terms.earlyRedemption;
  return {
    schemaVersion: 1,
    principal: terms.principal.amount.toFixed(),
    rate: terms.rate.toFixed(),
    startDate: terms.startDate,
    maturityDate: terms.maturityDate,
    couponFrequency: terms.couponFrequency,
    dayCount: terms.dayCount,
    compounding: terms.compounding,
    businessDayConvention: terms.businessDayConvention,
    calendar,
    earlyRedemption:
      rule.type === "reduced_rate"
        ? { type: "reduced_rate", rate: rule.rate.toFixed() }
        : rule.type === "forfeit_accrued_fraction"
          ? { type: "forfeit_accrued_fraction", fraction: rule.fraction.toFixed() }
          : rule,
  };
}
