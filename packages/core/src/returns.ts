// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import { calculateDaysBetween, type IsoDate } from "./iso-date";
import { err, ok, type Result } from "./result";

/** An amount on a date. For XIRR: negative = money invested, positive = money received or value held. */
export type DatedAmount = { readonly date: IsoDate; readonly amount: Decimal };

export type XirrError = DomainError<"xirr_invalid_flows" | "xirr_no_solution">;

/** Rates are searched above this (−100% would mean everything was lost, where the formula breaks). */
const LOWEST_RATE = new Decimal("-0.999999999");
const HIGHEST_RATE = new Decimal(1_000_000);
/** Convergence is relative to the growth factor 1 + r, so rates near −100% are as precise as any other. */
const RELATIVE_PRECISION = new Decimal("1e-14");
const isPreciseEnough = (step: Decimal, rate: Decimal): boolean =>
  step.abs().lessThan(RELATIVE_PRECISION.times(rate.plus(1)));

/**
 * The annual rate `r` at which the flows' present value is zero (money-weighted return), with the
 * spreadsheet convention: Σ amountᵢ / (1 + r)^(daysᵢ / 365), days counted from the earliest flow. Newton's
 * method from 10%, falling back to bisection when Newton leaves the valid range or doesn't converge.
 *
 * Needs at least one negative and one positive flow on different dates (`xirr_invalid_flows`);
 * `xirr_no_solution` if no rate in (−100%, +100,000,000%) solves it.
 */
export function calculateXirr(flows: readonly DatedAmount[]): Result<Decimal, XirrError> {
  const nonZero = flows.filter(({ amount }) => !amount.isZero());
  const hasNegative = nonZero.some(({ amount }) => amount.isNegative());
  const hasPositive = nonZero.some(({ amount }) => amount.isPositive());
  const dates = new Set(nonZero.map(({ date }) => date));
  if (!hasNegative || !hasPositive || dates.size < 2) return err({ code: "xirr_invalid_flows" });

  const start = nonZero.reduce<IsoDate | undefined>(
    (earliest, { date }) => (earliest === undefined || date < earliest ? date : earliest),
    undefined,
  );
  if (start === undefined) return err({ code: "xirr_invalid_flows" });
  const terms = nonZero.map(({ date, amount }) => ({
    years: new Decimal(calculateDaysBetween(start, date)).dividedBy(365),
    amount,
  }));
  const presentValue = (rate: Decimal): Decimal =>
    terms.reduce(
      (sum, { years, amount }) => sum.plus(amount.dividedBy(rate.plus(1).pow(years))),
      new Decimal(0),
    );
  const derivative = (rate: Decimal): Decimal =>
    terms.reduce(
      (sum, { years, amount }) => sum.minus(years.times(amount).dividedBy(rate.plus(1).pow(years.plus(1)))),
      new Decimal(0),
    );

  let rate = new Decimal("0.1");
  for (let iteration = 0; iteration < 100; iteration += 1) {
    const slope = derivative(rate);
    if (slope.isZero()) break;
    const next = rate.minus(presentValue(rate).dividedBy(slope));
    if (!next.isFinite() || next.lessThanOrEqualTo(LOWEST_RATE) || next.greaterThan(HIGHEST_RATE)) break;
    if (isPreciseEnough(next.minus(rate), next)) return ok(next);
    rate = next;
  }
  return bisect(presentValue);
}

function bisect(presentValue: (rate: Decimal) => Decimal): Result<Decimal, XirrError> {
  let low = LOWEST_RATE;
  let high = new Decimal(1);
  const lowSign = presentValue(low).isPositive();
  while (presentValue(high).isPositive() === lowSign) {
    if (high.greaterThanOrEqualTo(HIGHEST_RATE)) return err({ code: "xirr_no_solution" });
    high = high.times(10);
  }
  for (let iteration = 0; iteration < 400 && !isPreciseEnough(high.minus(low), low); iteration += 1) {
    const middle = low.plus(high).dividedBy(2);
    if (presentValue(middle).isPositive() === lowSign) low = middle;
    else high = middle;
  }
  return ok(low.plus(high).dividedBy(2));
}

/**
 * A valuation point for TWR: the value just before the day's external flow, and that flow (positive = money
 * put in, negative = money taken out, e.g. a coupon paid to the holder).
 */
export type TwrPoint = { readonly date: IsoDate; readonly valueBeforeFlow: Decimal; readonly flow: Decimal };

export type TwrError = DomainError<"twr_invalid_points">;

/**
 * Time-weighted return: each period's growth between flows, chain-linked, so money added or withdrawn
 * doesn't distort it. `cumulative` over the whole span; `annualized` only for spans of a year or more
 * (annualizing shorter spans exaggerates them). Periods that start at zero value are skipped.
 */
export function calculateTwr(
  points: readonly TwrPoint[],
): Result<{ readonly cumulative: Decimal; readonly annualized: Decimal | undefined }, TwrError> {
  const first = points[0];
  const last = points.at(-1);
  const isOrdered = points.every(
    (point, index) => index === 0 || (points[index - 1]?.date ?? "") < point.date,
  );
  if (first === undefined || last === undefined || points.length < 2 || !isOrdered) {
    return err({ code: "twr_invalid_points" });
  }
  let growth = new Decimal(1);
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (previous === undefined || current === undefined) continue;
    const startValue = previous.valueBeforeFlow.plus(previous.flow);
    if (startValue.lessThanOrEqualTo(0)) continue;
    growth = growth.times(current.valueBeforeFlow.dividedBy(startValue));
  }
  const cumulative = growth.minus(1);
  const days = calculateDaysBetween(first.date, last.date);
  const annualized =
    days >= 365 && growth.isPositive() ? growth.pow(new Decimal(365).dividedBy(days)).minus(1) : undefined;
  return ok({ cumulative, annualized });
}
