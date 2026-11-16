// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "@tego/core";

/** Options for {@link formatIsoDate}. */
export type FormatIsoDateOptions = {
  /** BCP 47 formatting locale, e.g. `es-PY`. */
  readonly locale: string;
  readonly dateStyle?: "full" | "long" | "medium" | "short";
};

/**
 * Formats a calendar date (`2026-07-01` → `1 de julio de 2026`). The date is placed at UTC midnight and
 * formatted in UTC, so no time zone can shift it to the previous or next day.
 */
export function formatIsoDate(date: IsoDate, options: FormatIsoDateOptions): string {
  const [year, month, day] = date.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new RangeError(`Malformed IsoDate ${date}`);
  }
  return new Intl.DateTimeFormat(options.locale, {
    dateStyle: options.dateStyle ?? "long",
    timeZone: "UTC",
  }).format(Date.UTC(year, month - 1, day));
}
