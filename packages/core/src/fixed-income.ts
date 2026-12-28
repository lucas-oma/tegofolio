// SPDX-License-Identifier: AGPL-3.0-only
import { assertNever } from "./assert-never";
import { adjustDate, type BusinessDayCalendar, type BusinessDayConvention } from "./business-day-calendar";
import { calculateYearFraction, type DayCountConvention } from "./day-count";
import { Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import { addDays, addMonths, type IsoDate } from "./iso-date";
import { createMoney, multiplyMoney, type Money } from "./money";
import { type Rate } from "./rate";
import { err, ok, type Result } from "./result";

/** How often interest is paid. `at_maturity`: once, together with the principal. */
export const COUPON_FREQUENCIES = ["monthly", "quarterly", "semiannual", "annual", "at_maturity"] as const;
export type CouponFrequency = (typeof COUPON_FREQUENCIES)[number];

/**
 * How interest grows. `simple`: principal × rate × year fraction per period. `compound`: principal ×
 * ((1 + rate)^years − 1), only for a single payment at maturity (periodic coupons are paid out, so they
 * don't compound).
 */
export const COMPOUNDING_METHODS = ["simple", "compound"] as const;
export type CompoundingMethod = (typeof COMPOUNDING_METHODS)[number];

/**
 * What happens if the holder cancels before maturity (ADR-0019). An estimate only: the amount actually
 * received, once recorded, is what counts.
 * - `not_allowed`: can't be cancelled (it may still be sold to someone else);
 * - `forfeit_interest_days`: loses `days` of interest at the contract rate, even if that reaches principal;
 * - `reduced_rate`: interest for the time held is recalculated at `rate`; coupons already paid above it are
 *   taken back;
 * - `forfeit_accrued_fraction`: loses `fraction` (0–1) of the interest accrued since the last coupon.
 */
export type EarlyRedemptionRule =
  | { readonly type: "not_allowed" }
  | { readonly type: "forfeit_interest_days"; readonly days: number }
  | { readonly type: "reduced_rate"; readonly rate: Rate }
  | { readonly type: "forfeit_accrued_fraction"; readonly fraction: Decimal };

export const EARLY_REDEMPTION_RULE_TYPES = [
  "not_allowed",
  "forfeit_interest_days",
  "reduced_rate",
  "forfeit_accrued_fraction",
] as const satisfies readonly EarlyRedemptionRule["type"][];

/** Terms of a fixed-rate instrument (a time deposit, a bond held to maturity). */
export type FixedRateTerms = {
  readonly principal: Money;
  readonly startDate: IsoDate;
  readonly maturityDate: IsoDate;
  /** Annual nominal rate, as a fraction (0.095 = 9.5%). */
  readonly rate: Rate;
  readonly couponFrequency: CouponFrequency;
  readonly dayCount: DayCountConvention;
  readonly compounding: CompoundingMethod;
  /** How payment dates move when they fall on a non-business day. Accrual uses the unadjusted dates. */
  readonly businessDayConvention: BusinessDayConvention;
  readonly earlyRedemption: EarlyRedemptionRule;
};

/** One interest period and what's paid at its end. Amounts are exact; round only when recording. */
export type CashflowPeriod = {
  readonly accrualStart: IsoDate;
  readonly accrualEnd: IsoDate;
  readonly paymentDate: IsoDate;
  readonly interest: Money;
  readonly principal: Money;
};

export type InvalidTermsError = DomainError<"invalid_terms"> & {
  readonly details: {
    readonly reason: "maturity_not_after_start" | "principal_not_positive" | "compound_needs_single_payment";
  };
};

function monthsPerPeriod(frequency: Exclude<CouponFrequency, "at_maturity">): number {
  switch (frequency) {
    case "monthly":
      return 1;
    case "quarterly":
      return 3;
    case "semiannual":
      return 6;
    case "annual":
      return 12;
    default:
      return assertNever(frequency);
  }
}

function isMonthEnd(date: IsoDate): boolean {
  return addDays(date, 1).endsWith("-01");
}

/** Last day of the month `months` away from `date`. */
function monthEndAfter(date: IsoDate, months: number): IsoDate {
  const firstOfMonth = addDays(date, 1 - Number(date.slice(8, 10)));
  return addDays(addMonths(firstOfMonth, months + 1), -1);
}

/**
 * Coupon dates, generated backwards from maturity so that an irregular period, if any, is the first one.
 * If maturity is the last day of a month, every date is (31 Mar → 30 Apr → 31 May).
 */
function generateAccrualDates(terms: FixedRateTerms): IsoDate[] {
  const { startDate, maturityDate, couponFrequency } = terms;
  if (couponFrequency === "at_maturity") return [startDate, maturityDate];
  const step = monthsPerPeriod(couponFrequency);
  const endOfMonth = isMonthEnd(maturityDate);
  const dates: IsoDate[] = [maturityDate];
  for (let periods = 1; ; periods += 1) {
    const date = endOfMonth
      ? monthEndAfter(maturityDate, -step * periods)
      : addMonths(maturityDate, -step * periods);
    if (date <= startDate) break;
    dates.unshift(date);
  }
  dates.unshift(startDate);
  return dates;
}

export function validateTerms(terms: FixedRateTerms): InvalidTermsError | undefined {
  if (terms.maturityDate <= terms.startDate) {
    return { code: "invalid_terms", details: { reason: "maturity_not_after_start" } };
  }
  if (terms.principal.amount.lessThanOrEqualTo(0)) {
    return { code: "invalid_terms", details: { reason: "principal_not_positive" } };
  }
  if (terms.compounding === "compound" && terms.couponFrequency !== "at_maturity") {
    return { code: "invalid_terms", details: { reason: "compound_needs_single_payment" } };
  }
  return undefined;
}

export function calculateInterest(
  terms: FixedRateTerms,
  start: IsoDate,
  end: IsoDate,
  calendar: BusinessDayCalendar,
): Money {
  const years = calculateYearFraction({ start, end, convention: terms.dayCount, calendar });
  switch (terms.compounding) {
    case "simple":
      return multiplyMoney(terms.principal, terms.rate.times(years));
    case "compound":
      return multiplyMoney(terms.principal, new Decimal(1).plus(terms.rate).pow(years).minus(1));
    default:
      return assertNever(terms.compounding);
  }
}

/**
 * Expected interest and principal payments of a fixed-rate instrument held to maturity.
 * Interest accrues on unadjusted dates; payment dates move per `businessDayConvention`.
 */
export function generateCashflowSchedule(options: {
  readonly terms: FixedRateTerms;
  readonly calendar: BusinessDayCalendar;
}): Result<readonly CashflowPeriod[], InvalidTermsError> {
  const { terms, calendar } = options;
  const invalid = validateTerms(terms);
  if (invalid !== undefined) return err(invalid);

  const dates = generateAccrualDates(terms);
  const zero = createMoney("0", terms.principal.currency);
  let accrualStart = terms.startDate;
  const periods = dates.slice(1).map((accrualEnd, index, ends): CashflowPeriod => {
    const period = {
      accrualStart,
      accrualEnd,
      paymentDate: adjustDate(accrualEnd, terms.businessDayConvention, calendar),
      interest: calculateInterest(terms, accrualStart, accrualEnd, calendar),
      principal: index === ends.length - 1 ? terms.principal : zero,
    };
    accrualStart = accrualEnd;
    return period;
  });
  return ok(periods);
}

/**
 * Interest earned but not yet paid on `asOf`: from the start of the current period up to `asOf`. Zero on or
 * before the start date, and from maturity on (by then it's been paid). Exact, not rounded.
 */
export function calculateAccruedInterest(options: {
  readonly terms: FixedRateTerms;
  readonly calendar: BusinessDayCalendar;
  readonly asOf: IsoDate;
}): Result<Money, InvalidTermsError> {
  const { terms, calendar } = options;
  const schedule = generateCashflowSchedule({ terms, calendar });
  return schedule.ok ? ok(calculateInterestInPeriods({ ...options, periods: schedule.value })) : schedule;
}

/** The same with the schedule already generated, to value many dates. */
export function calculateInterestInPeriods(options: {
  readonly terms: FixedRateTerms;
  readonly calendar: BusinessDayCalendar;
  readonly periods: readonly CashflowPeriod[];
  readonly asOf: IsoDate;
}): Money {
  const { terms, calendar, periods, asOf } = options;
  const current = periods.find(({ accrualStart, accrualEnd }) => accrualStart <= asOf && asOf < accrualEnd);
  return current === undefined
    ? createMoney("0", terms.principal.currency)
    : calculateInterest(terms, current.accrualStart, asOf, calendar);
}
