// SPDX-License-Identifier: AGPL-3.0-only
import { type Rate } from "@tego/core";

import { toNumericString } from "./to-numeric-string";

/** Options for {@link formatPercent}. */
export type FormatPercentOptions = {
  /** BCP 47 formatting locale, e.g. `es-PY`. */
  readonly locale: string;
  readonly maximumFractionDigits?: number;
  /** Show `+` for positive values (change indicators). */
  readonly isSigned?: boolean;
};

/** Formats a rate (a fraction, e.g. `0.0253`) as a localized percentage (`2,53 %`). */
export function formatPercent(rate: Rate, options: FormatPercentOptions): string {
  return new Intl.NumberFormat(options.locale, {
    style: "percent",
    maximumFractionDigits: options.maximumFractionDigits ?? 2,
    signDisplay: options.isSigned === true ? "exceptZero" : "auto",
  }).format(toNumericString(rate));
}
