// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Formats a month (`2026-07`, or any date in it) as a localized month and year (`julio de 2026`, or `jul 26`
 * with `style: "short"`), in UTC so no time zone shifts it.
 */
export function formatYearMonth(
  yearMonth: string,
  options: { readonly locale: string; readonly style?: "long" | "short" },
): string {
  const [year, month] = yearMonth.split("-").map(Number);
  if (year === undefined || month === undefined || Number.isNaN(year) || Number.isNaN(month)) {
    throw new RangeError(`Malformed year-month ${yearMonth}`);
  }
  const style = options.style ?? "long";
  return new Intl.DateTimeFormat(options.locale, {
    month: style,
    year: style === "long" ? "numeric" : "2-digit",
    timeZone: "UTC",
  }).format(Date.UTC(year, month - 1, 1));
}
