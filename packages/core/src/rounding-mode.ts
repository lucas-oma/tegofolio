// SPDX-License-Identifier: AGPL-3.0-only
import { assertNever } from "./assert-never";
import { Decimal, type DecimalRounding } from "./decimal";

/**
 * How to round at a boundary.
 * - `half_even`: to nearest, ties to even (banker's). The default.
 * - `half_up`: to nearest, ties away from zero.
 * - `down`: toward zero (truncate).
 * - `up`: away from zero.
 */
export type RoundingMode = "half_even" | "half_up" | "down" | "up";

/** The rounding mode used when none is declared. */
export const DEFAULT_ROUNDING_MODE: RoundingMode = "half_even";

/** Maps a {@link RoundingMode} to the decimal library's rounding constant. */
export function toDecimalRounding(mode: RoundingMode): DecimalRounding {
  switch (mode) {
    case "half_even":
      return Decimal.ROUND_HALF_EVEN;
    case "half_up":
      return Decimal.ROUND_HALF_UP;
    case "down":
      return Decimal.ROUND_DOWN;
    case "up":
      return Decimal.ROUND_UP;
    default:
      return assertNever(mode);
  }
}
