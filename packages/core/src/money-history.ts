// SPDX-License-Identifier: AGPL-3.0-only
import { type RateFinder, type MissingRateOnDateError } from "./converted-returns";
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type FixedIncomeValuation } from "./fixed-income-returns";
import { convertWithRates } from "./fx";
import { InvariantViolationError } from "./invariant-violation-error";
import { type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { err, ok, type Result } from "./result";
import { calculateXirr, type DatedAmount } from "./returns";
import {
  calculateUnitHolding,
  findPriceOn,
  type DatedPrice,
  type OpeningUnits,
  type UnitEntry,
  type UnitsNotHeldError,
} from "./unit-holding";
import { listUnitFlows, type UnitIncome } from "./unit-returns";

/**
 * The money that moved between a holder and what they own, and what it's worth on `asOf` (ADR-0037 §5).
 * Everything about how it did over a period can be worked out from this, for one product or for many.
 */
export type MoneyHistory = {
  readonly currency: CurrencyCode;
  readonly asOf: IsoDate;
  /** Negative: put in. Positive: received. A period that starts later begins by putting in its value then. */
  readonly flows: readonly DatedAmount[];
  readonly value: Decimal;
};

/** Everything received and still held, minus everything put in. Unrounded. */
export function calculateGain({ flows, value }: MoneyHistory): Decimal {
  return flows.reduce((sum, { amount }) => sum.plus(amount), value);
}

/** The part that belongs to someone who owns `fraction` of it. */
export function takeMoneyHistoryPart(history: MoneyHistory, fraction: Decimal): MoneyHistory {
  return {
    ...history,
    flows: history.flows.map(({ date, amount }) => ({ date, amount: amount.times(fraction) })),
    value: history.value.times(fraction),
  };
}

/** Several products as one. All must be in `currency` and valued on `asOf`. */
export function combineMoneyHistories(
  histories: readonly MoneyHistory[],
  { currency, asOf }: Pick<MoneyHistory, "currency" | "asOf">,
): MoneyHistory {
  if (histories.some((history) => history.currency !== currency || history.asOf !== asOf)) {
    throw new InvariantViolationError("money_histories_differ", "Expected the same currency and date");
  }
  return {
    currency,
    asOf,
    flows: histories.flatMap(({ flows }) => flows),
    value: histories.reduce((sum, { value }) => sum.plus(value), new Decimal(0)),
  };
}

/** The same history in another currency, each amount at its own day's rate. */
export function convertMoneyHistory(
  history: MoneyHistory,
  to: CurrencyCode,
  rateOn: RateFinder,
): Result<MoneyHistory, MissingRateOnDateError> {
  const { currency, asOf } = history;
  if (currency === to) return ok(history);
  const convert = (amount: Decimal, date: IsoDate): Decimal | undefined => {
    if (amount.isZero()) return amount;
    const rate = rateOn(currency, date);
    return convertWithRates(createMoney(amount, currency), to, rate === undefined ? [] : [rate])?.amount;
  };
  const flows: DatedAmount[] = [];
  for (const { date, amount } of history.flows) {
    const converted = convert(amount, date);
    if (converted === undefined) return err({ code: "missing_fx_rate", details: { currency, date } });
    flows.push({ date, amount: converted });
  }
  const value = convert(history.value, asOf);
  return value === undefined
    ? err({ code: "missing_fx_rate", details: { currency, date: asOf } })
    : ok({ currency: to, asOf, flows, value });
}

type Period = {
  /** Counts what happened after this day, starting from the value at its end. Without it, from the start. */
  readonly from?: IsoDate | undefined;
  readonly asOf: IsoDate;
};

/** A deposit's history; `undefined` if it hadn't started on `asOf`. */
export function createFixedIncomeMoneyHistory(
  valuation: FixedIncomeValuation,
  { from, asOf }: Period,
): MoneyHistory | undefined {
  const { principal, startDate } = valuation.terms;
  if (startDate > asOf) return undefined;
  const isStartedBefore = from !== undefined && startDate <= from;
  return {
    currency: principal.currency,
    asOf,
    flows: [
      isStartedBefore
        ? { date: from, amount: valuation.valueOn(from).negated() }
        : { date: startDate, amount: principal.amount.negated() },
      ...[...valuation.cashReceivedByDate(asOf)]
        .filter(([date]) => !isStartedBefore || date > from)
        .map(([date, amount]) => ({ date, amount })),
    ],
    value: valuation.valueOn(asOf),
  };
}

/** The history of a share, fund or coin; `undefined` when its cost, its first day or a price isn't known. */
export function createUnitMoneyHistory(
  options: Period & {
    readonly currency: CurrencyCode;
    readonly opening: (OpeningUnits & { readonly date: IsoDate | undefined }) | undefined;
    readonly entries: readonly UnitEntry[];
    readonly income: readonly UnitIncome[];
    readonly prices: readonly DatedPrice[];
  },
): Result<MoneyHistory | undefined, UnitsNotHeldError> {
  const { currency, opening, entries, prices, from, asOf } = options;
  const valueOn = (date: IsoDate): Result<Decimal | undefined, UnitsNotHeldError> => {
    const holding = calculateUnitHolding({ currency, opening, entries, asOf: date });
    if (!holding.ok) return holding;
    const { quantity } = holding.value;
    return ok(quantity.isZero() ? quantity : findPriceOn(prices, date)?.price.amount.times(quantity));
  };
  const value = valueOn(asOf);
  if (!value.ok) return value;
  if (value.value === undefined) return ok(undefined);

  const isHeldBefore = from !== undefined && opening?.date !== undefined && opening.date <= from;
  if (!isHeldBefore) {
    const flows = listUnitFlows(options);
    return ok(flows === undefined ? undefined : { currency, asOf, flows, value: value.value });
  }
  const startValue = valueOn(from);
  if (!startValue.ok) return startValue;
  if (startValue.value === undefined) return ok(undefined);
  // What it cost doesn't matter when the period starts from what it was worth.
  const later = listUnitFlows({ ...options, opening: undefined })?.filter(({ date }) => date > from) ?? [];
  return ok({
    currency,
    asOf,
    flows: [{ date: from, amount: startValue.value.negated() }, ...later],
    value: value.value,
  });
}

export type IndexComparison = {
  /** What the same money, moved on the same dates, would be worth had it grown with the index. */
  readonly indexValue: Decimal;
  /** What it's worth minus `indexValue`: positive when it did better than the index. */
  readonly difference: Decimal;
  /** Both as a yearly rate, as fractions; `undefined` when there isn't one. */
  readonly xirr: Decimal | undefined;
  readonly indexXirr: Decimal | undefined;
};

/**
 * Compares what happened with an index: consumer prices, or something with a price. `undefined` if the index
 * isn't known on one of the dates, never a guess.
 */
export function compareWithIndex(
  { flows, value, asOf }: MoneyHistory,
  indexOn: (date: IsoDate) => Decimal | undefined,
): IndexComparison | undefined {
  let units = new Decimal(0);
  for (const { date, amount } of flows) {
    const level = indexOn(date);
    if (level === undefined || !level.isPositive() || level.isZero()) return undefined;
    units = units.minus(amount.dividedBy(level));
  }
  const last = indexOn(asOf);
  if (last === undefined || !last.isPositive() || last.isZero()) return undefined;
  const indexValue = units.times(last);
  const rateWith = (finalValue: Decimal): Decimal | undefined => {
    const rate = calculateXirr([...flows, { date: asOf, amount: finalValue }]);
    return rate.ok ? rate.value : undefined;
  };
  return {
    indexValue,
    difference: value.minus(indexValue),
    xirr: rateWith(value),
    indexXirr: rateWith(indexValue),
  };
}
