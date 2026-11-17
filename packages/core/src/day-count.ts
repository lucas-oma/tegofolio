// SPDX-License-Identifier: AGPL-3.0-only
import { assertNever } from "./assert-never";
import { countBusinessDays, type BusinessDayCalendar } from "./business-day-calendar";
import { Decimal } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";
import { calculateDaysBetween, createIsoDate, type IsoDate } from "./iso-date";

/**
 * Day-count conventions (ISDA 2006 §4.16):
 * - `act_365_fixed`: actual days / 365;
 * - `act_360`: actual days / 360;
 * - `thirty_360`: 30/360 Bond Basis (§4.16(f));
 * - `thirty_e_360`: 30E/360 Eurobond Basis (§4.16(g));
 * - `act_act_isda`: actual days split by calendar year, over 365 or 366;
 * - `bus_252`: business days / 252 (used in Brazil), needs a business-day calendar.
 */
export const DAY_COUNT_CONVENTIONS = [
  "act_365_fixed",
  "act_360",
  "thirty_360",
  "thirty_e_360",
  "act_act_isda",
  "bus_252",
] as const;
export type DayCountConvention = (typeof DAY_COUNT_CONVENTIONS)[number];

function parts(date: IsoDate): { year: number; month: number; day: number } {
  const [year = 0, month = 0, day = 0] = date.split("-").map(Number);
  return { year, month, day };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function thirty360Days(start: IsoDate, end: IsoDate, variant: "bond" | "eurobond"): number {
  const a = parts(start);
  const b = parts(end);
  const day1 = Math.min(a.day, 30);
  const day2 = variant === "eurobond" ? Math.min(b.day, 30) : b.day === 31 && day1 >= 30 ? 30 : b.day;
  return 360 * (b.year - a.year) + 30 * (b.month - a.month) + (day2 - day1);
}

function actActIsda(start: IsoDate, end: IsoDate): Decimal {
  let total = new Decimal(0);
  let cursor = start;
  while (cursor < end) {
    const { year } = parts(cursor);
    const nextYearStart = createIsoDate({ year: year + 1, month: 1, day: 1 });
    if (!nextYearStart.ok) throw new InvariantViolationError("invalid_date", `No 1 January after ${cursor}`);
    const segmentEnd = nextYearStart.value < end ? nextYearStart.value : end;
    total = total.plus(
      new Decimal(calculateDaysBetween(cursor, segmentEnd)).dividedBy(isLeapYear(year) ? 366 : 365),
    );
    cursor = segmentEnd;
  }
  return total;
}

/**
 * Fraction of a year between `start` and `end` under `convention`, exact (40 significant digits). Negative
 * when `end` is before `start`.
 *
 * @throws InvariantViolationError `calendar_required` for `bus_252` without a calendar.
 */
export function calculateYearFraction(options: {
  readonly start: IsoDate;
  readonly end: IsoDate;
  readonly convention: DayCountConvention;
  readonly calendar?: BusinessDayCalendar | undefined;
}): Decimal {
  const { start, end, convention } = options;
  if (end < start) return calculateYearFraction({ ...options, start: end, end: start }).negated();
  switch (convention) {
    case "act_365_fixed":
      return new Decimal(calculateDaysBetween(start, end)).dividedBy(365);
    case "act_360":
      return new Decimal(calculateDaysBetween(start, end)).dividedBy(360);
    case "thirty_360":
      return new Decimal(thirty360Days(start, end, "bond")).dividedBy(360);
    case "thirty_e_360":
      return new Decimal(thirty360Days(start, end, "eurobond")).dividedBy(360);
    case "act_act_isda":
      return actActIsda(start, end);
    case "bus_252":
      if (options.calendar === undefined) {
        throw new InvariantViolationError("calendar_required", "BUS/252 needs a business-day calendar");
      }
      return new Decimal(countBusinessDays(start, end, options.calendar)).dividedBy(252);
    default:
      return assertNever(convention);
  }
}
