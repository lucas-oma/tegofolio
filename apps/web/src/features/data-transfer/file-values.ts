// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate } from "@tego/core";

import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";

/** Which comes first when a date doesn't start with its year. */
export const DATE_ORDERS = ["day_first", "month_first"] as const;
export type DateOrder = (typeof DATE_ORDERS)[number];

/** What separates decimals. The other one groups thousands. */
export const DECIMAL_SEPARATORS = [",", "."] as const;
export type DecimalSeparator = (typeof DECIMAL_SEPARATORS)[number];

const toIsoDate = (year: string, month: string, day: string): IsoDate | undefined => {
  const parsed = parseIsoDate(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`);
  return parsed.ok ? parsed.value : undefined;
};

/** A date as banks and brokers write it, with or without a time after it. */
export function readFileDate(value: string, order: DateOrder): IsoDate | undefined {
  const text = value.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, "");
  const yearFirst =
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (yearFirst !== null) {
    const [, year = "", month = "", day = ""] = yearFirst;
    return toIsoDate(year, month, day);
  }
  const yearLast = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(text);
  if (yearLast === null) return undefined;
  const [, first = "", second = "", year = ""] = yearLast;
  const fullYear = year.length === 2 ? `20${year}` : year;
  return order === "day_first" ? toIsoDate(fullYear, second, first) : toIsoDate(fullYear, first, second);
}

const LOCALE_BY_SEPARATOR: Readonly<Record<DecimalSeparator, string>> = { ",": "es-PY", ".": "en-US" };

/** An amount without its sign, which files use in different ways. */
export type FileNumber = { readonly value: string; readonly isNegative: boolean };

/** A number as banks and brokers write it: with a currency, a percent sign, a minus or parentheses. */
export function readFileNumber(value: string, separator: DecimalSeparator): FileNumber | undefined {
  // Letters and symbols before or after it: "USD 10", "Gs. 10", "10 %".
  const text = value
    .trim()
    .replace(/^([-+(]?)\s*(?:\p{L}+\.?|\p{Sc})*\s*/u, "$1")
    .replace(/\s*(?:\p{L}+|\p{Sc}|%)\s*(\)?)$/u, "$1");
  const match = /^([-+(]?)\s*([\d.,\s]+?)\s*([-)]?)$/.exec(text);
  if (match === null) return undefined;
  const [, before = "", digits = "", after = ""] = match;
  if ((before === "(") !== (after === ")") || (before !== "" && after === "-")) return undefined;
  const parsed = parseLocalizedDecimal(digits, LOCALE_BY_SEPARATOR[separator]);
  return parsed === undefined
    ? undefined
    : { value: parsed, isNegative: before === "-" || before === "(" || after === "-" };
}

/** The only option that reads every value; if several do and agree, the first; otherwise `undefined`. */
function guess<Option>(
  values: readonly string[],
  options: readonly Option[],
  read: (value: string, option: Option) => string | FileNumber | undefined,
): Option | undefined {
  const filled = values.filter((value) => value.trim() !== "");
  const readings = options.flatMap((option) => {
    const all = filled.map((value) => read(value, option));
    return all.includes(undefined) ? [] : [{ option, text: JSON.stringify(all) }];
  });
  const [first] = readings;
  return readings.every(({ text }) => text === first?.text) ? first?.option : undefined;
}

/** Whether days or months come first; `undefined` if the dates can be read both ways. */
export const guessDateOrder = (values: readonly string[]): DateOrder | undefined =>
  guess(values, DATE_ORDERS, readFileDate);

/** What separates decimals; `undefined` if the numbers can be read both ways. */
export const guessDecimalSeparator = (values: readonly string[]): DecimalSeparator | undefined =>
  guess(values, [".", ","], readFileNumber);
