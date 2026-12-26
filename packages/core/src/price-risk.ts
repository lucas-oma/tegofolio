// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { addDays, calculateDaysBetween, type IsoDate } from "./iso-date";
import { calculateUnitHolding, type DatedPrice, type OpeningUnits, type UnitEntry } from "./unit-holding";
import { type UnitIncome } from "./unit-returns";

/** What 1 put into something on the first day had become. */
export type GrowthPoint = { readonly date: IsoDate; readonly level: Decimal };

/**
 * How something with a price grew since it was held, oldest first: splits don't count as a fall, and
 * dividends as if they stayed invested. Before it was held neither is known, so earlier prices are left out.
 */
export function createGrowthSeries(options: {
  readonly currency: CurrencyCode;
  readonly opening: (OpeningUnits & { readonly date: IsoDate }) | undefined;
  readonly entries: readonly UnitEntry[];
  readonly income: readonly UnitIncome[];
  /** One a day, in any order. */
  readonly prices: readonly DatedPrice[];
  readonly asOf: IsoDate;
}): readonly GrowthPoint[] {
  const { currency, opening, entries, income, asOf } = options;
  if (opening === undefined) return [];
  const prices = options.prices
    .filter(({ date }) => date >= opening.date && date <= asOf)
    .sort((a, b) => a.date.localeCompare(b.date));
  const splits = entries.flatMap((entry) => (entry.type === "split" ? [entry] : []));
  const dividends = income.flatMap(({ type, date, amount }) => {
    if (type !== "dividend") return [];
    const holding = calculateUnitHolding({ currency, opening, entries, asOf: date });
    const quantity = holding.ok ? holding.value.quantity : new Decimal(0);
    return quantity.isZero() ? [] : [{ date, perUnit: amount.amount.dividedBy(quantity) }];
  });

  const points: GrowthPoint[] = [];
  let previous: { readonly date: IsoDate; readonly price: Decimal; readonly level: Decimal } | undefined;
  for (const { date, price } of prices) {
    if (previous === undefined || previous.price.isZero()) {
      previous = { date, price: price.amount, level: previous?.level ?? new Decimal(1) };
    } else {
      const since = previous.date;
      /** Units on a day for each one held at the previous price. */
      const unitsOn = (until: IsoDate): Decimal =>
        splits
          .filter((split) => split.date > since && split.date <= until)
          .reduce((units, { ratio }) => units.times(ratio), new Decimal(1));
      const received = dividends
        .filter((dividend) => dividend.date > since && dividend.date <= date)
        .reduce((sum, dividend) => sum.plus(dividend.perUnit.times(unitsOn(dividend.date))), new Decimal(0));
      const worth = price.amount.times(unitsOn(date)).plus(received);
      previous = { date, price: price.amount, level: previous.level.times(worth).dividedBy(previous.price) };
    }
    points.push({ date, level: previous.level });
  }
  return points;
}

export type PriceRisk = {
  readonly from: IsoDate;
  readonly to: IsoDate;
  /** How much it moves in a year, as a fraction: the deviation of its returns, in yearly terms. */
  readonly volatility: Decimal;
  /** The worst fall from a high to a later low, as a positive fraction; `undefined` if it never fell. */
  readonly largestFall:
    { readonly fraction: Decimal; readonly from: IsoDate; readonly to: IsoDate } | undefined;
  /** As a fraction; `undefined` with less than a year, where it would say little. */
  readonly yearlyReturn: Decimal | undefined;
};

const DAYS_IN_YEAR = 365;
/** Long enough for weekends and holidays; a longer gap would hide what happened in it. */
const MAX_GAP_DAYS = 10;
const MIN_POINTS = 60;
const MIN_DAYS = 85;

/**
 * How much something's price moved, from its latest stretch of prices without long gaps. `undefined` with
 * less than about three months of them: a few prices say nothing about risk.
 */
export function calculatePriceRisk(series: readonly GrowthPoint[]): PriceRisk | undefined {
  const gapIndex = series.findLastIndex((point, index) => {
    const before = series[index - 1];
    return before !== undefined && addDays(before.date, MAX_GAP_DAYS) < point.date;
  });
  const points = series.slice(Math.max(gapIndex, 0));
  const [first] = points;
  const last = points.at(-1);
  if (first === undefined || last === undefined || points.length < MIN_POINTS) return undefined;
  const days = calculateDaysBetween(first.date, last.date);
  if (days < MIN_DAYS || points.some(({ level }) => level.isZero())) return undefined;

  const returns: Decimal[] = [];
  let high = first;
  let previous = first;
  let largestFall: PriceRisk["largestFall"];
  for (const point of points.slice(1)) {
    returns.push(point.level.dividedBy(previous.level).minus(1));
    previous = point;
    if (point.level.greaterThan(high.level)) high = point;
    const fraction = new Decimal(1).minus(point.level.dividedBy(high.level));
    if (fraction.greaterThan(largestFall?.fraction ?? 0)) {
      largestFall = { fraction, from: high.date, to: point.date };
    }
  }
  const mean = returns.reduce((sum, value) => sum.plus(value), new Decimal(0)).dividedBy(returns.length);
  const variance = returns
    .reduce((sum, value) => sum.plus(value.minus(mean).pow(2)), new Decimal(0))
    .dividedBy(returns.length - 1);
  // Shares have a price on working days and coins every day, so the prices themselves say how many a year.
  const returnsPerYear = new Decimal(returns.length).times(DAYS_IN_YEAR).dividedBy(days);
  return {
    from: first.date,
    to: last.date,
    volatility: variance.times(returnsPerYear).sqrt(),
    largestFall,
    yearlyReturn:
      days < DAYS_IN_YEAR
        ? undefined
        : last.level.dividedBy(first.level).pow(new Decimal(DAYS_IN_YEAR).dividedBy(days)).minus(1),
  };
}

/**
 * The Sharpe ratio: the yearly return above a risk-free rate, for each unit of volatility. `undefined`
 * without a yearly return or without any movement.
 */
export function calculateSharpeRatio(
  { yearlyReturn, volatility }: Pick<PriceRisk, "yearlyReturn" | "volatility">,
  riskFreeRate: Decimal,
): Decimal | undefined {
  return yearlyReturn === undefined || volatility.isZero()
    ? undefined
    : yearlyReturn.minus(riskFreeRate).dividedBy(volatility);
}
