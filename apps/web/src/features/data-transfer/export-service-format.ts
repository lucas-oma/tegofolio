// SPDX-License-Identifier: AGPL-3.0-only
import { type CsvDelimiter } from "./csv";

/**
 * The delimiter spreadsheets expect for a formatting locale: `;` where the decimal separator is a comma (so
 * numbers keep their comma), `,` elsewhere.
 */
export function delimiterFor(formatLocale: string): CsvDelimiter {
  const decimal = new Intl.NumberFormat(formatLocale)
    .formatToParts(1.5)
    .find(({ type }) => type === "decimal");
  return decimal?.value === "," ? ";" : ",";
}
