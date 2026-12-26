// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import { createMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";

/** 1 unit of `base` = `rate` units of `quote` (e.g. 1 USD = 6,060.86 PYG). `rate` is positive. */
export type ExchangeRate = {
  readonly base: CurrencyCode;
  readonly quote: CurrencyCode;
  readonly rate: Decimal;
};

/** Returned when the rate doesn't connect the two currencies. */
export type FxRateMismatchError = DomainError<"fx_rate_mismatch">;

/**
 * Converts `money` into `to` using `rate`, directly (base → quote) or inversely (quote → base). The result
 * is exact up to 40 significant digits and **not rounded**: round only at display or payout time.
 */
export function convertMoney(
  money: Money,
  options: { readonly to: CurrencyCode; readonly rate: ExchangeRate },
): Result<Money, FxRateMismatchError> {
  const { to, rate } = options;
  if (money.currency === to) return ok(money);
  if (money.currency === rate.base && to === rate.quote) {
    return ok(createMoney(money.amount.times(rate.rate), to));
  }
  if (money.currency === rate.quote && to === rate.base) {
    return ok(createMoney(money.amount.dividedBy(rate.rate), to));
  }
  return err({
    code: "fx_rate_mismatch",
    details: { from: money.currency, to, rateBase: rate.base, rateQuote: rate.quote },
  });
}

/** Whether `rate` can convert between `a` and `b`, in either direction. */
export function isRateForPair(rate: ExchangeRate, a: CurrencyCode, b: CurrencyCode): boolean {
  return (rate.base === a && rate.quote === b) || (rate.base === b && rate.quote === a);
}

/** Converts with the first of `rates` that connects the two currencies; `undefined` when none does. */
export function convertWithRates(
  money: Money,
  to: CurrencyCode,
  rates: readonly ExchangeRate[],
): Money | undefined {
  if (money.currency === to) return money;
  const rate = rates.find((candidate) => isRateForPair(candidate, money.currency, to));
  const converted = rate === undefined ? undefined : convertMoney(money, { to, rate });
  return converted?.ok === true ? converted.value : undefined;
}

/** Exposed so callers can build rates from stored decimal strings without importing the library. */
export function createExchangeRate(
  base: CurrencyCode,
  quote: CurrencyCode,
  rate: Decimal | string,
): ExchangeRate {
  return { base, quote, rate: new Decimal(rate) };
}
