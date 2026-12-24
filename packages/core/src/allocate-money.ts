// SPDX-License-Identifier: AGPL-3.0-only
import { getMinorUnits, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createMoney, roundMoney, type Money } from "./money";

/**
 * Rounds the parts of a whole to minor units so they add up **exactly** to the rounded whole: every part
 * is rounded down, and the units left over go to the largest remainders (ties to the earlier part). Parts
 * are zero or positive.
 */
export function roundMoneyParts(parts: readonly Decimal[], currency: CurrencyCode): readonly Money[] {
  const minorUnit = new Decimal(10).pow(-getMinorUnits(currency));
  const zero = new Decimal(0);
  const whole = roundMoney(createMoney(Decimal.sum(zero, ...parts), currency)).amount;
  const floors = parts.map((part, index) => {
    const floor = part.dividedBy(minorUnit).floor().times(minorUnit);
    return { index, floor, remainder: part.minus(floor) };
  });
  const allocated = floors.reduce((sum, { floor }) => sum.plus(floor), zero);
  const missingUnits = whole.minus(allocated).dividedBy(minorUnit).toNumber();
  const receivers = new Set(
    [...floors]
      .sort((a, b) => b.remainder.comparedTo(a.remainder) || a.index - b.index)
      .slice(0, missingUnits)
      .map(({ index }) => index),
  );
  return floors.map(({ index, floor }) =>
    createMoney(receivers.has(index) ? floor.plus(minorUnit) : floor, currency),
  );
}

/**
 * Splits `total` in proportion to `weights` (zero or positive), in whole minor units that add up exactly
 * to `total` rounded. When every weight is zero, so is every part.
 */
export function allocateMoney(total: Money, weights: readonly Decimal[]): readonly Money[] {
  const weightSum = weights.reduce((sum, weight) => sum.plus(weight), new Decimal(0));
  if (weightSum.isZero()) return weights.map(() => createMoney("0", total.currency));
  const { amount } = roundMoney(total);
  return roundMoneyParts(
    weights.map((weight) => amount.times(weight).dividedBy(weightSum)),
    total.currency,
  );
}
