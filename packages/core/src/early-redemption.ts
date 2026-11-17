// SPDX-License-Identifier: AGPL-3.0-only
import { assertNever } from "./assert-never";
import { adjustDate, type BusinessDayCalendar } from "./business-day-calendar";
import { calculateYearFraction } from "./day-count";
import { type DomainError } from "./domain-error";
import {
  calculateInterest,
  generateCashflowSchedule,
  validateTerms,
  type FixedRateTerms,
  type InvalidTermsError,
} from "./fixed-income";
import { addDays, type IsoDate } from "./iso-date";
import { addMoney, createMoney, multiplyMoney, subtractMoney, sumMoney, type Money } from "./money";
import { type Rate } from "./rate";
import { err, ok, type Result } from "./result";

/** What cancelling on a date would pay, before taxes. Exact amounts; round only when recording. */
export type EarlyRedemptionEstimate = {
  readonly principal: Money;
  /** Interest accrued at the contract rate since the last coupon. */
  readonly accruedInterest: Money;
  /** Coupons already due before the redemption date (relevant when a penalty takes them back). */
  readonly couponsPaid: Money;
  readonly penalty: Money;
  /** principal + accruedInterest − penalty. */
  readonly total: Money;
};

export type EarlyRedemptionError =
  | InvalidTermsError
  | DomainError<"early_redemption_not_allowed">
  | (DomainError<"invalid_redemption_date"> & { readonly details: { readonly reason: "outside_term" } });

/**
 * Estimates what the holder receives by cancelling on `asOf`, per the terms' early-redemption rule
 * (ADR-0019). `asOf` must be strictly between the start and maturity dates.
 */
export function estimateEarlyRedemption(options: {
  readonly terms: FixedRateTerms;
  readonly calendar: BusinessDayCalendar;
  readonly asOf: IsoDate;
}): Result<EarlyRedemptionEstimate, EarlyRedemptionError> {
  const { terms, calendar, asOf } = options;
  const schedule = generateCashflowSchedule({ terms, calendar });
  if (!schedule.ok) return schedule;
  const rule = terms.earlyRedemption;
  if (rule.type === "not_allowed") return err({ code: "early_redemption_not_allowed" });
  if (asOf <= terms.startDate || asOf >= terms.maturityDate) {
    return err({ code: "invalid_redemption_date", details: { reason: "outside_term" } });
  }

  const currency = terms.principal.currency;
  const paidPeriods = schedule.value.filter(({ accrualEnd }) => accrualEnd <= asOf);
  const couponsPaid = sumMoney(
    paidPeriods.map(({ interest }) => interest),
    currency,
  );
  const lastCouponDate = paidPeriods.at(-1)?.accrualEnd ?? terms.startDate;
  const accruedInterest = calculateInterest(terms, lastCouponDate, asOf, calendar);

  const simpleInterest = (rate: Rate, start: IsoDate): Money =>
    multiplyMoney(
      terms.principal,
      rate.times(calculateYearFraction({ start, end: asOf, convention: terms.dayCount, calendar })),
    );

  let penalty: Money;
  switch (rule.type) {
    case "forfeit_interest_days":
      penalty = simpleInterest(terms.rate, addDays(asOf, -rule.days));
      break;
    case "reduced_rate":
      penalty = subtractMoney(
        addMoney(accruedInterest, couponsPaid),
        simpleInterest(rule.rate, terms.startDate),
      );
      break;
    case "forfeit_accrued_fraction":
      penalty = multiplyMoney(accruedInterest, rule.fraction);
      break;
    default:
      return assertNever(rule);
  }

  return ok({
    principal: terms.principal,
    accruedInterest,
    couponsPaid,
    penalty,
    total: subtractMoney(addMoney(terms.principal, accruedInterest), penalty),
  });
}

/**
 * Terms of the deposit a matured one renews into (a rollover). It starts on the matured deposit's payment
 * date with the principal, plus the final payment's interest if `reinvestInterest`. The new rate and
 * maturity come from the bank's receipt; everything else carries over unless overridden.
 */
export function generateRolloverTerms(options: {
  readonly maturedTerms: FixedRateTerms;
  readonly calendar: BusinessDayCalendar;
  readonly reinvestInterest: boolean;
  readonly rate: Rate;
  readonly maturityDate: IsoDate;
  readonly overrides?: Partial<
    Pick<
      FixedRateTerms,
      "couponFrequency" | "dayCount" | "compounding" | "businessDayConvention" | "earlyRedemption"
    >
  >;
}): Result<FixedRateTerms, InvalidTermsError> {
  const { maturedTerms, calendar } = options;
  const schedule = generateCashflowSchedule({ terms: maturedTerms, calendar });
  if (!schedule.ok) return schedule;
  const finalPeriod = schedule.value.at(-1);
  const finalInterest = finalPeriod?.interest ?? createMoney("0", maturedTerms.principal.currency);

  const renewed: FixedRateTerms = {
    ...maturedTerms,
    ...options.overrides,
    principal: options.reinvestInterest
      ? addMoney(maturedTerms.principal, finalInterest)
      : maturedTerms.principal,
    startDate: adjustDate(maturedTerms.maturityDate, maturedTerms.businessDayConvention, calendar),
    maturityDate: options.maturityDate,
    rate: options.rate,
  };
  const invalid = validateTerms(renewed);
  return invalid === undefined ? ok(renewed) : err(invalid);
}
