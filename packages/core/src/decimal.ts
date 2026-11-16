// SPDX-License-Identifier: AGPL-3.0-only
import DecimalJs from "decimal.js";

/**
 * The only decimal constructor used in Tego. All money and rate math goes through it.
 *
 * - `precision: 40` significant digits, well above the 28 digits of the `numeric(28, 10)` money
 *   columns, so intermediate results never lose precision.
 * - The default rounding is half-even (banker's) for the rare operations that round implicitly
 *   (e.g. non-terminating division). Explicit rounding happens only at boundaries (see `roundMoney`).
 * - Exponent notation is disabled in a wide range so `toString()` always returns plain digits.
 */
export const Decimal = DecimalJs.clone({
  precision: 40,
  rounding: DecimalJs.ROUND_HALF_EVEN,
  toExpNeg: -40,
  toExpPos: 40,
});

/** An arbitrary-precision decimal number created by {@link Decimal}. */
export type Decimal = InstanceType<typeof Decimal>;

/** A rounding constant of the decimal library (`Decimal.ROUND_HALF_EVEN`, …). */
export type DecimalRounding = DecimalJs.Rounding;

/** A decimal written as a string (e.g. `"1234.50"`) or an existing {@link Decimal}. Never a float. */
export type DecimalInput = Decimal | string;
