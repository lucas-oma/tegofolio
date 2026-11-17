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

function validateTerms(terms: FixedRateTerms): InvalidTermsError | undefined {
  if (terms.maturityDate <= terms.startDate) {
    return { code: "invalid_terms", details: { reason: "maturity_not_after_start" } };
  }
  if (!terms.principal.amount.isPositive() || terms.principal.amount.isZero()) {
    return { code: "invalid_terms", details: { reason: "principal_not_positive" } };
  }
  if (terms.compounding === "compound" && terms.couponFrequency !== "at_maturity") {
    return { code: "invalid_terms", details: { reason: "compound_needs_single_payment" } };
  }
  return undefined;
}

function calculateInterest(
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
  const periods: CashflowPeriod[] = [];
  for (let index = 1; index < dates.length; index += 1) {
    const accrualStart = dates[index - 1];
    const accrualEnd = dates[index];
    if (accrualStart === undefined || accrualEnd === undefined) continue;
    periods.push({
      accrualStart,
      accrualEnd,
      paymentDate: adjustDate(accrualEnd, terms.businessDayConvention, calendar),
      interest: calculateInterest(terms, accrualStart, accrualEnd, calendar),
      principal: index === dates.length - 1 ? terms.principal : zero,
    });
  }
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
  const { terms, calendar, asOf } = options;
  const schedule = generateCashflowSchedule({ terms, calendar });
  if (!schedule.ok) return schedule;
  const current = schedule.value.find(
    ({ accrualStart, accrualEnd }) => accrualStart <= asOf && asOf < accrualEnd,
  );
  if (current === undefined) return ok(createMoney("0", terms.principal.currency));
  return ok(calculateInterest(terms, current.accrualStart, asOf, calendar));
}
