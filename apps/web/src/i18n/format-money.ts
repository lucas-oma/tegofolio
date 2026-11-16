// SPDX-License-Identifier: AGPL-3.0-only
import { getMinorUnits, roundMoney, type Money } from "@tego/core";

import { toNumericString } from "./to-numeric-string";

/** Options for {@link formatMoney}. */
export type FormatMoneyOptions = {
  /** BCP 47 formatting locale, e.g. `es-PY`. */
  readonly locale: string;
  /** Short form for charts and summary tiles (`₲71,7 M`). Always show the full value nearby. */
  readonly isCompact?: boolean;
  /** Show `+` for positive amounts (change indicators). */
  readonly isSigned?: boolean;
};

/**
 * Formats money for display. This is a display boundary, so the amount is rounded here (half-even, to
 * the currency's ISO 4217 minor units), and the decimal string is passed to `Intl` so it never becomes
 * a float. Thousands grouping is always on, so `5000` renders as `5.000`.
 */
export function formatMoney(money: Money, options: FormatMoneyOptions): string {
  const minorUnits = getMinorUnits(money.currency);
  const formatter = new Intl.NumberFormat(options.locale, {
    style: "currency",
    currency: money.currency,
    currencyDisplay: "narrowSymbol",
    useGrouping: "always",
    signDisplay: options.isSigned === true ? "exceptZero" : "auto",
    ...(options.isCompact === true
      ? { notation: "compact", maximumFractionDigits: 1 }
      : { minimumFractionDigits: minorUnits, maximumFractionDigits: minorUnits }),
  });
  const amount = options.isCompact === true ? money.amount : roundMoney(money).amount;
  return formatter.format(toNumericString(amount));
}
