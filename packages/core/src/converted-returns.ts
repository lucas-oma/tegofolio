// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { type Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import {
  calculateFixedIncomeReturns,
  type FixedIncomeReturns,
  type FixedIncomeValuation,
} from "./fixed-income-returns";
import { convertWithRates, type ExchangeRate } from "./fx";
import { type IsoDate } from "./iso-date";
import { createMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";
import { type UnitEntry, type UnitsNotHeldError } from "./unit-holding";
import { calculateUnitReturns, type UnitReturns } from "./unit-returns";

/** The exchange rate of a currency on a date; `undefined` if it isn't known, never a guess. */
export type RateFinder = (currency: CurrencyCode, date: IsoDate) => ExchangeRate | undefined;

/** An exchange rate is missing on `date`. */
export type MissingRateOnDateError = DomainError<"missing_fx_rate">;

/** Converts amounts on their dates, and remembers the first rate it didn't find. */
function createConverter(to: CurrencyCode, rateOn: RateFinder) {
  let missing: { readonly currency: CurrencyCode; readonly date: IsoDate } | undefined;
  return {
    convert: (money: Money, date: IsoDate): Money => {
      const rate = money.currency === to ? undefined : rateOn(money.currency, date);
      const converted = convertWithRates(money, to, rate === undefined ? [] : [rate]);
      if (converted !== undefined) return converted;
      missing ??= { currency: money.currency, date };
      return createMoney("0", to);
    },
    /** The result, unless a rate it needed was missing. */
    finish: <T>(result: T): Result<T, MissingRateOnDateError> =>
      missing === undefined ? ok(result) : err({ code: "missing_fx_rate", details: { ...missing } }),
  };
}

/**
 * Returns of deposits in any currency, seen from `currency`: every amount is converted at its own day's
 * rate, so they include what the exchange rate added or took away (ADR-0037 §4).
 */
export function calculateConvertedFixedIncomeReturns(options: {
  readonly valuations: readonly FixedIncomeValuation[];
  readonly currency: CurrencyCode;
  readonly asOf: IsoDate;
  readonly rateOn: RateFinder;
}): Result<FixedIncomeReturns, MissingRateOnDateError> {
  const { currency, asOf } = options;
  const converter = createConverter(currency, options.rateOn);
  const convertAmount = (amount: Decimal, from: CurrencyCode, date: IsoDate): Decimal =>
    amount.isZero() ? amount : converter.convert(createMoney(amount, from), date).amount;
  const valuations = options.valuations
    .filter(({ terms }) => terms.startDate <= asOf)
    .map((valuation): FixedIncomeValuation => {
      const { principal, startDate } = valuation.terms;
      const from = principal.currency;
      return {
        terms: { ...valuation.terms, principal: converter.convert(principal, startDate) },
        valueOn: (date) => convertAmount(valuation.valueOn(date), from, date),
        amountsOn: (date) => {
          const amounts = valuation.amountsOn(date);
          return {
            principal: convertAmount(amounts.principal, from, date),
            interest: convertAmount(amounts.interest, from, date),
          };
        },
        cashReceivedByDate: (until) =>
          new Map(
            [...valuation.cashReceivedByDate(until)].map(
              ([date, cash]) => [date, convertAmount(cash, from, date)] as const,
            ),
          ),
      };
    });
  return converter.finish(calculateFixedIncomeReturns({ valuations, currency, asOf }));
}

/** The same for a share, fund or coin: its cost, sales, income and value, each at its own day's rate. */
export function calculateConvertedUnitReturns(
  options: Parameters<typeof calculateUnitReturns>[0] & {
    readonly to: CurrencyCode;
    readonly rateOn: RateFinder;
  },
): Result<UnitReturns, MissingRateOnDateError | UnitsNotHeldError> {
  const { opening, entries, income, price, asOf, to } = options;
  const { convert, finish } = createConverter(to, options.rateOn);
  const returns = calculateUnitReturns({
    currency: to,
    // Without the day they were bought, what they cost in another currency isn't known either.
    opening: opening && {
      ...opening,
      cost:
        opening.cost === undefined || opening.date === undefined
          ? undefined
          : convert(opening.cost, opening.date),
    },
    entries: entries
      .filter(({ date }) => date <= asOf)
      .map((entry): UnitEntry => {
        if (entry.type === "split") return entry;
        const fee = entry.fee === undefined ? undefined : convert(entry.fee, entry.date);
        return { ...entry, amount: convert(entry.amount, entry.date), fee };
      }),
    income: income
      .filter(({ date }) => date <= asOf)
      .map((item) => ({ ...item, amount: convert(item.amount, item.date) })),
    price: price === undefined ? undefined : convert(price, asOf),
    asOf,
  });
  return returns.ok ? finish(returns.value) : returns;
}
