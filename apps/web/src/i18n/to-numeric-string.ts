// SPDX-License-Identifier: AGPL-3.0-only
import { type Decimal } from "@tego/core";

/**
 * Converts a decimal to the exact numeric string `Intl.NumberFormat#format` accepts, so formatting never
 * goes through a float. `toFixed()` without arguments always returns plain digits (no exponent).
 */
export function toNumericString(value: Decimal): `${number}` {
  // Boundary cast: `toFixed()` output is a plain decimal literal, which is exactly `${number}`.
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return value.toFixed() as `${number}`;
}
