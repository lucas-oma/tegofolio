// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { convertWithRates, type ExchangeRate } from "./fx";
import { isZeroMoney, subtractMoney, sumMoney, type Money } from "./money";
import { calculateNetWorth, type MissingFxRateError } from "./net-worth";
import { createRate, type Rate } from "./rate";
import { ok, type Result } from "./result";

/** Something owned or owed, and the group it's counted in (a type, a currency, a country…). */
export type BreakdownItem = {
  readonly key: string;
  readonly value: Money;
  readonly isDebt: boolean;
};

/** How what a household owns is divided (ADR-0037 §5). In the base currency, unrounded. */
export type Breakdown = {
  readonly owned: Money;
  /** They lower net worth, but aren't a part of what's owned. */
  readonly debts: Money;
  readonly netWorth: Money;
  /** Largest first; they add up to `owned`. */
  readonly parts: readonly {
    readonly key: string;
    readonly total: Money;
    /** Of what's owned, as a fraction; `undefined` when that isn't positive. */
    readonly share: Rate | undefined;
  }[];
};

/** Divides what's owned by key. Every currency needs a rate to the base currency. */
export function calculateBreakdown(options: {
  readonly baseCurrency: CurrencyCode;
  readonly items: readonly BreakdownItem[];
  readonly rates: readonly ExchangeRate[];
}): Result<Breakdown, MissingFxRateError> {
  const { baseCurrency, items, rates } = options;
  const checked = calculateNetWorth({
    baseCurrency,
    rates,
    balances: items.map(({ value, isDebt }) => ({ principal: value, isDebt })),
  });
  if (!checked.ok) return checked;
  const sumInBase = (group: readonly BreakdownItem[]): Money =>
    sumMoney(
      group.flatMap(({ value }) => convertWithRates(value, baseCurrency, rates) ?? []),
      baseCurrency,
    );
  const ownedItems = items.filter(({ isDebt }) => !isDebt);
  const owned = sumInBase(ownedItems);
  const debts = sumInBase(items.filter(({ isDebt }) => isDebt));
  const parts = [...new Set(ownedItems.map(({ key }) => key))]
    .map((key) => ({ key, total: sumInBase(ownedItems.filter((item) => item.key === key)) }))
    .filter(({ total }) => !isZeroMoney(total))
    .sort((a, b) => b.total.amount.comparedTo(a.total.amount) || a.key.localeCompare(b.key))
    .map(({ key, total }) => ({
      key,
      total,
      share: owned.amount.greaterThan(0) ? createRate(total.amount.dividedBy(owned.amount)) : undefined,
    }));
  return ok({ owned, debts, netWorth: subtractMoney(owned, debts), parts });
}
