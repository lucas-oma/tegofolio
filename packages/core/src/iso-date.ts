// SPDX-License-Identifier: AGPL-3.0-only
import { Temporal } from "temporal-polyfill";

import { type Brand } from "./brand";
import { type DomainError } from "./domain-error";
import { err, ok, type Result } from "./result";

/**
 * A calendar date in `YYYY-MM-DD` form, with no time and no time zone. Every financial date (issue,
 * maturity, payout, `asOf`) is an `IsoDate`, never a `Date` or a timestamp.
 *
 * Because the format is fixed-width, string order equals chronological order.
 */
export type IsoDate = Brand<string, "iso_date">;

/** Returned when a value isn't a valid calendar date in `YYYY-MM-DD` form. */
export type InvalidIsoDateError = DomainError<"invalid_iso_date">;

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function fromPlainDate(plainDate: Temporal.PlainDate): IsoDate {
  // Brand boundary: Temporal guarantees a valid date and `toString()` yields YYYY-MM-DD for years
  // 0000–9999, the only range `parseIsoDate` accepts.
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return plainDate.toString() as IsoDate;
}

function toPlainDate(date: IsoDate): Temporal.PlainDate {
  return Temporal.PlainDate.from(date);
}

/** Validates a `YYYY-MM-DD` string that names a real calendar date (rejects `2026-02-29`). */
export function parseIsoDate(value: string): Result<IsoDate, InvalidIsoDateError> {
  if (!ISO_DATE_PATTERN.test(value)) {
    return err({ code: "invalid_iso_date", details: { value } });
  }
  try {
    return ok(fromPlainDate(Temporal.PlainDate.from(value, { overflow: "reject" })));
  } catch {
    return err({ code: "invalid_iso_date", details: { value } });
  }
}

/** Builds a date from its parts (`month` 1–12), rejecting impossible dates. */
export function createIsoDate(parts: {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}): Result<IsoDate, InvalidIsoDateError> {
  try {
    return ok(fromPlainDate(Temporal.PlainDate.from(parts, { overflow: "reject" })));
  } catch {
    return err({ code: "invalid_iso_date", details: { ...parts } });
  }
}

/** Adds (or, if negative, subtracts) calendar days. */
export function addDays(date: IsoDate, days: number): IsoDate {
  return fromPlainDate(toPlainDate(date).add({ days }));
}

/** Adds calendar months, clamping to the last day of the month (Jan 31 + 1 month → Feb 28/29). */
export function addMonths(date: IsoDate, months: number): IsoDate {
  return fromPlainDate(toPlainDate(date).add({ months }, { overflow: "constrain" }));
}

/** Adds calendar years, clamping Feb 29 to Feb 28 in non-leap years. */
export function addYears(date: IsoDate, years: number): IsoDate {
  return fromPlainDate(toPlainDate(date).add({ years }, { overflow: "constrain" }));
}

/** Actual number of days from `start` to `end` (negative if `end` is earlier). */
export function calculateDaysBetween(start: IsoDate, end: IsoDate): number {
  return toPlainDate(start).until(toPlainDate(end), { largestUnit: "days" }).days;
}

/** −1 if `a` is earlier, 0 if the same day, 1 if later. */
export function compareIsoDates(a: IsoDate, b: IsoDate): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whether `a` is strictly earlier than `b`. */
export function isBefore(a: IsoDate, b: IsoDate): boolean {
  return a < b;
}

/** Whether `a` is strictly later than `b`. */
export function isAfter(a: IsoDate, b: IsoDate): boolean {
  return a > b;
}

/** ISO day of week of `date` (1 = Monday … 7 = Sunday). */
export function getDayOfWeek(date: IsoDate): DayOfWeek {
  const dayOfWeek = toPlainDate(date).dayOfWeek;
  switch (dayOfWeek) {
    case 1:
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
    case 7:
      return dayOfWeek;
    default:
      throw new RangeError(`Unexpected ISO day of week ${dayOfWeek}`);
  }
}
