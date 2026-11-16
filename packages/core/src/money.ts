// SPDX-License-Identifier: AGPL-3.0-only
import { getMinorUnits, type CurrencyCode } from "./currency";
import { Decimal, type DecimalInput } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";
import { DEFAULT_ROUNDING_MODE, toDecimalRounding, type RoundingMode } from "./rounding-mode";

/**
 * An exact amount in a specific currency. Money is never a bare number; arithmetic goes only through
 * the helpers in this module, which reject mixed currencies.
 *
 * `amount` is unrounded. Round only at explicit boundaries (display, payouts, persisted cashflows) with
 * {@link roundMoney}.
 */
export type Money = {
  readonly amount: Decimal;
  readonly currency: CurrencyCode;
};

/** Options for {@link roundMoney}. */
export type RoundMoneyOptions = {
  /** Defaults to half-even (banker's rounding). */
  readonly mode?: RoundingMode;
  /** Number of decimal places. Defaults to the currency's ISO 4217 minor units. */
  readonly decimalPlaces?: number;
};

/**
 * Creates a {@link Money}. `amount` is a decimal string (e.g. `"1234.50"`) or a `Decimal`, never a
 * JavaScript number, to keep binary floating point out of money.
 *
 * @throws InvariantViolationError `non_finite_amount` if the amount is NaN or infinite.
 */
export function createMoney(amount: DecimalInput, currency: CurrencyCode): Money {
  const value = new Decimal(amount);
  if (!value.isFinite()) {
    throw new InvariantViolationError(
      "non_finite_amount",
      `Money amount must be finite, got ${value.toString()}`,
    );
  }
  return { amount: value, currency };
}

/**
 * Throws unless both amounts share a currency. Mixing currencies without an explicit FX conversion is a
 * bug, never a user error.
 *
 * @throws InvariantViolationError `currency_mismatch`.
 */
export function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new InvariantViolationError(
      "currency_mismatch",
      `Cannot combine ${a.currency} with ${b.currency} without an FX conversion`,
    );
  }
}

/** `a + b`, exact. Both must share a currency. */
export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { amount: a.amount.plus(b.amount), currency: a.currency };
}

/** `a − b`, exact. Both must share a currency. */
export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { amount: a.amount.minus(b.amount), currency: a.currency };
}

/** `−money`. */
export function negateMoney(money: Money): Money {
  return { amount: money.amount.negated(), currency: money.currency };
}

/**
 * `money × factor`, exact up to 40 significant digits. `factor` is a plain decimal (e.g. a rate
 * fraction or an ownership share), never another amount of money.
 */
export function multiplyMoney(money: Money, factor: DecimalInput): Money {
  return { amount: money.amount.times(new Decimal(factor)), currency: money.currency };
}

/**
 * Sums amounts that all share `currency`. `currency` is required so an empty list still has a well-typed
 * zero.
 */
export function sumMoney(amounts: readonly Money[], currency: CurrencyCode): Money {
  let total = createMoney("0", currency);
  for (const amount of amounts) {
    total = addMoney(total, amount);
  }
  return total;
}

/** Compares two amounts of the same currency: −1 if `a < b`, 0 if equal, 1 if `a > b`. */
export function compareMoney(a: Money, b: Money): -1 | 0 | 1 {
  assertSameCurrency(a, b);
  const comparison = a.amount.comparedTo(b.amount);
  return comparison < 0 ? -1 : comparison > 0 ? 1 : 0;
}

/** Whether the amount is zero (including −0). */
export function isZeroMoney(money: Money): boolean {
  return money.amount.isZero();
}

/** Whether the amount is strictly below zero. */
export function isNegativeMoney(money: Money): boolean {
  return money.amount.isNegative() && !money.amount.isZero();
}

/**
 * Rounds at a boundary (display, payout, persisted cashflow). By default it uses the currency's ISO 4217
 * minor units and half-even rounding. Never call it on intermediate results.
 */
export function roundMoney(money: Money, options: RoundMoneyOptions = {}): Money {
  const decimalPlaces = options.decimalPlaces ?? getMinorUnits(money.currency);
  const rounding = toDecimalRounding(options.mode ?? DEFAULT_ROUNDING_MODE);
  return {
    amount: money.amount.toDecimalPlaces(decimalPlaces, rounding),
    currency: money.currency,
  };
}
