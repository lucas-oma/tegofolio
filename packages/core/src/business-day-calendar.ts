// SPDX-License-Identifier: AGPL-3.0-only
import { assertNever } from "./assert-never";
import { InvariantViolationError } from "./invariant-violation-error";
import { addDays, getDayOfWeek, type DayOfWeek, type IsoDate } from "./iso-date";

/** Days that aren't business days: fixed weekend days plus a set of holidays (ADR-0018). */
export type BusinessDayCalendar = {
  readonly weekendDays: ReadonlySet<DayOfWeek>;
  readonly holidays: ReadonlySet<IsoDate>;
};

/** How a date that isn't a business day is moved (ISDA 2006 §4.12). */
export const BUSINESS_DAY_CONVENTIONS = [
  "none",
  "following",
  "modified_following",
  "preceding",
  "modified_preceding",
] as const;
export type BusinessDayConvention = (typeof BUSINESS_DAY_CONVENTIONS)[number];

/** A calendar where every day is a business day (no weekends, no holidays). */
export const NO_HOLIDAYS_CALENDAR: BusinessDayCalendar = { weekendDays: new Set(), holidays: new Set() };

/**
 * Builds a calendar from weekend days (ISO 1 = Monday … 7 = Sunday) and holiday dates.
 *
 * @throws InvariantViolationError `invalid_calendar` if every weekday is a weekend day.
 */
export function createBusinessDayCalendar(options: {
  readonly weekendDays: readonly number[];
  readonly holidays: readonly IsoDate[];
}): BusinessDayCalendar {
  const weekendDays = new Set<DayOfWeek>();
  for (const day of options.weekendDays) {
    if (day === 1 || day === 2 || day === 3 || day === 4 || day === 5 || day === 6 || day === 7) {
      weekendDays.add(day);
    } else {
      throw new InvariantViolationError("invalid_calendar", `Weekend day must be 1–7, got ${day}`);
    }
  }
  if (weekendDays.size === 7) {
    throw new InvariantViolationError(
      "invalid_calendar",
      "A calendar needs at least one business day per week",
    );
  }
  return { weekendDays, holidays: new Set(options.holidays) };
}

/** Whether banks are open on `date`. */
export function isBusinessDay(calendar: BusinessDayCalendar, date: IsoDate): boolean {
  return !calendar.weekendDays.has(getDayOfWeek(date)) && !calendar.holidays.has(date);
}

function rollToBusinessDay(date: IsoDate, step: 1 | -1, calendar: BusinessDayCalendar): IsoDate {
  let current = date;
  // A year of consecutive non-business days means the calendar data is broken.
  for (let attempt = 0; attempt < 366; attempt += 1) {
    if (isBusinessDay(calendar, current)) return current;
    current = addDays(current, step);
  }
  throw new InvariantViolationError("invalid_calendar", `No business day within a year of ${date}`);
}

/** Moves `date` to a business day according to `convention`. Business days never move. */
export function adjustDate(
  date: IsoDate,
  convention: BusinessDayConvention,
  calendar: BusinessDayCalendar,
): IsoDate {
  const month = date.slice(0, 7);
  switch (convention) {
    case "none":
      return date;
    case "following":
      return rollToBusinessDay(date, 1, calendar);
    case "preceding":
      return rollToBusinessDay(date, -1, calendar);
    case "modified_following": {
      const following = rollToBusinessDay(date, 1, calendar);
      return following.slice(0, 7) === month ? following : rollToBusinessDay(date, -1, calendar);
    }
    case "modified_preceding": {
      const preceding = rollToBusinessDay(date, -1, calendar);
      return preceding.slice(0, 7) === month ? preceding : rollToBusinessDay(date, 1, calendar);
    }
    default:
      return assertNever(convention);
  }
}

/** Adds (or subtracts, if negative) business days, starting from `date`. */
export function addBusinessDays(date: IsoDate, count: number, calendar: BusinessDayCalendar): IsoDate {
  const step = count < 0 ? -1 : 1;
  let current = date;
  for (let remaining = Math.abs(count); remaining > 0; remaining -= 1) {
    current = rollToBusinessDay(addDays(current, step), step, calendar);
  }
  return current;
}

/** Business days in [start, end), negative if `end` is earlier (as BUS/252 counts them). */
export function countBusinessDays(start: IsoDate, end: IsoDate, calendar: BusinessDayCalendar): number {
  if (end < start) return -countBusinessDays(end, start, calendar);
  let count = 0;
  for (let current = start; current < end; current = addDays(current, 1)) {
    if (isBusinessDay(calendar, current)) count += 1;
  }
  return count;
}
