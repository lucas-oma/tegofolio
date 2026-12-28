// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, Decimal, getMinorUnits, parseCurrencyCode, type Money } from "@tego/core";

import { parseLocalizedDecimal } from "./parse-localized-decimal";

const MAX_INTEGER_DIGITS = 15;

/** An amount as typed: `undefined` when empty, `"invalid"` when it isn't one in that currency. */
export function parseAmount(
  text: string,
  currency: string,
  formatLocale: string,
): Money | "invalid" | undefined {
  if (text.trim() === "") return undefined;
  const code = parseCurrencyCode(currency);
  const plain = parseLocalizedDecimal(text, formatLocale);
  if (!code.ok || plain === undefined) return "invalid";
  if ((plain.split(".")[0] ?? "").length > MAX_INTEGER_DIGITS) return "invalid";
  if (new Decimal(plain).decimalPlaces() > getMinorUnits(code.value)) return "invalid";
  return createMoney(plain, code.value);
}
