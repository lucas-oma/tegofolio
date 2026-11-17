// SPDX-License-Identifier: AGPL-3.0-only
import { type Decimal } from "@tego/core";

import { toNumericString } from "./to-numeric-string";

/**
 * Formats a plain decimal (e.g. an exchange rate) in the user's locale, keeping up to
 * `maximumFractionDigits` decimals. Unlike money, it isn't rounded to a currency's minor units:
 * 1 USD = 6.060,86 PYG must not show as 6.061.
 */
export function formatDecimal(
  value: Decimal,
  options: { readonly locale: string; readonly maximumFractionDigits?: number },
): string {
  return new Intl.NumberFormat(options.locale, {
    useGrouping: "always",
    maximumFractionDigits: options.maximumFractionDigits ?? 6,
  }).format(toNumericString(value));
}
