// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { type Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import { convertMoney, isRateForPair, type ExchangeRate } from "./fx";
import { addMoney, createMoney, multiplyMoney, negateMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";

/** One position's value on a date: principal plus, optionally, interest earned but not yet paid. */
export type PositionBalance = {
  readonly principal: Money;
  /** Same currency as `principal`. */
  readonly accruedInterest?: Money | undefined;
  /** The household's part of a shared account, from 0 to 1 (`calculateHouseholdFraction`). Default: all. */
  readonly householdFraction?: Decimal | undefined;
  /** Money owed (a positive balance) instead of owned: it's subtracted. */
  readonly isDebt?: boolean | undefined;
};

/** A household's net worth. Amounts are unrounded; round only for display. */
export type NetWorth = {
  /** Everything converted to the base currency. */
  readonly total: Money;
  /** Totals in each original currency, base currency first, then alphabetical. */
  readonly byCurrency: readonly Money[];
  /** The rates used, so every converted number is traceable (CONTRIBUTING §2). */
  readonly ratesUsed: readonly ExchangeRate[];
};

/** Returned when a currency has no rate to the base currency. */
export type MissingFxRateError = DomainError<"missing_fx_rate">;

/** What a balance adds to (or, for a debt, takes from) the household's net worth. */
function toHouseholdValue(balance: PositionBalance): Money {
  const { principal, accruedInterest, householdFraction, isDebt } = balance;
  const whole = accruedInterest === undefined ? principal : addMoney(principal, accruedInterest);
  const owned = householdFraction === undefined ? whole : multiplyMoney(whole, householdFraction);
  return isDebt === true ? negateMoney(owned) : owned;
}

/**
 * Sums balances per currency and converts each total to `baseCurrency` with the given rates (one per
 * currency, either direction). It never guesses a rate: missing ones are reported together.
 */
export function calculateNetWorth(options: {
  readonly baseCurrency: CurrencyCode;
  readonly balances: readonly PositionBalance[];
  readonly rates: readonly ExchangeRate[];
}): Result<NetWorth, MissingFxRateError> {
  const { baseCurrency } = options;
  const totals = new Map<CurrencyCode, Money>();
  for (const balance of options.balances) {
    const value = toHouseholdValue(balance);
    const current = totals.get(value.currency);
    totals.set(value.currency, current === undefined ? value : addMoney(current, value));
  }

  const byCurrency = [...totals.values()].sort((a, b) =>
    a.currency === baseCurrency ? -1 : b.currency === baseCurrency ? 1 : a.currency.localeCompare(b.currency),
  );

  let total = createMoney("0", baseCurrency);
  const ratesUsed: ExchangeRate[] = [];
  const missing: string[] = [];
  for (const amount of byCurrency) {
    if (amount.currency === baseCurrency) {
      total = addMoney(total, amount);
      continue;
    }
    const rate = options.rates.find((candidate) => isRateForPair(candidate, amount.currency, baseCurrency));
    const converted = rate === undefined ? undefined : convertMoney(amount, { to: baseCurrency, rate });
    if (rate === undefined || !converted?.ok) {
      missing.push(amount.currency);
      continue;
    }
    total = addMoney(total, converted.value);
    ratesUsed.push(rate);
  }

  if (missing.length > 0) {
    return err({ code: "missing_fx_rate", details: { currencies: missing.sort(), baseCurrency } });
  }
  return ok({ total, byCurrency, ratesUsed });
}
