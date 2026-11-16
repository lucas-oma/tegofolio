// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate } from "@tego/core";

/**
 * The calendar date at instant `now` in `timeZone` (e.g. `2026-11-16T02:00Z` is still `2026-11-15` in
 * Asunción). This is where the clock is read; the date is then passed to core as `asOf`.
 */
export function getBusinessDate(options: { readonly now: Date; readonly timeZone: string }): IsoDate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: options.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(options.now);
  const part = (type: "year" | "month" | "day"): string =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  const parsed = parseIsoDate(`${part("year")}-${part("month")}-${part("day")}`);
  if (!parsed.ok) {
    throw new RangeError(`Could not derive a business date in ${options.timeZone}`);
  }
  return parsed.value;
}
