// SPDX-License-Identifier: AGPL-3.0-only
import { type Brand } from "./brand";
import { Decimal, type DecimalInput } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";

/**
 * A rate expressed as a **fraction** (9.5% → `0.095`), never as a percentage. Convert to and from
 * percentages only at the edges (UI, imports) with {@link fromPercent} / {@link toPercent}.
 */
export type Rate = Brand<Decimal, "rate">;

/**
 * Creates a rate from a fraction. Negative rates are allowed (they exist in some markets).
 *
 * @throws InvariantViolationError `non_finite_rate` if the value is NaN or infinite.
 */
export function createRate(fraction: DecimalInput): Rate {
  const value = new Decimal(fraction);
  if (!value.isFinite()) {
    throw new InvariantViolationError("non_finite_rate", `Rate must be finite, got ${value.toString()}`);
  }
  // Brand boundary: the value was validated just above.
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return value as Rate;
}

/** Creates a rate from a percentage (`"9.5"` → 0.095). Use only at input edges. */
export function fromPercent(percent: DecimalInput): Rate {
  return createRate(new Decimal(percent).dividedBy(100));
}

/** Converts a rate to a percentage (0.095 → `9.5`). Use only at display edges. */
export function toPercent(rate: Rate): Decimal {
  return rate.times(100);
}
