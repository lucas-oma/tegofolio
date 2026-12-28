// SPDX-License-Identifier: AGPL-3.0-only
import { type BusinessDayCalendar } from "./business-day-calendar";
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { calculateInterestInPeriods, generateCashflowSchedule, type FixedRateTerms } from "./fixed-income";
import { type IsoDate } from "./iso-date";
import { type CashflowKind } from "./ledger-vocabulary";
import { createMoney, type Money } from "./money";
import { type Result } from "./result";
import {
  calculateTwr,
  calculateXirr,
  type DatedAmount,
  type TwrError,
  type TwrPoint,
  type XirrError,
} from "./returns";

/** An expected payment (not cancelled), as stored after a sync. */
export type ExpectedPaymentInput = {
  readonly id: string;
  readonly unadjustedDate: IsoDate;
  readonly amount: Money;
  readonly kind: CashflowKind;
};

/** Money recorded against an expected payment on a date: cash that reached the holder and tax withheld. */
export type ReceiptInput = {
  readonly cashflowId: string;
  readonly date: IsoDate;
  readonly cash: Decimal;
  readonly tax: Decimal;
};

/** A deposit's value on any date, and the money that moved between it and the holder. */
export type FixedIncomeValuation = {
  readonly terms: FixedRateTerms;
  /**
   * Value at the end of `date`, after that day's receipts: zero before the start; otherwise principal (until
   * maturity) plus interest accrued since the last coupon date plus payments earned (on their unadjusted
   * dates) and not yet settled.
   */
  valueOn(date: IsoDate): Decimal;
  /** The same value, split into principal still owed and interest earned and not received. */
  amountsOn(date: IsoDate): { readonly principal: Decimal; readonly interest: Decimal };
  /** Cash received by the holder per date, up to `asOf` (tax withheld isn't cash received). */
  cashReceivedByDate(asOf: IsoDate): ReadonlyMap<IsoDate, Decimal>;
};

/**
 * Values a fixed-rate deposit from its terms, expected payments and recorded receipts (ADR-0023). Pure and
 * exact; dates are compared on unadjusted payment dates, so a coupon counts as owed even while its payment
 * is moved to the next business day.
 *
 * When the issuer failed on `frozenOn`, nothing is earned or falls due after that date, but money received
 * later still counts (ADR-0028 §3).
 */
export function createFixedIncomeValuation(options: {
  readonly terms: FixedRateTerms;
  readonly calendar: BusinessDayCalendar;
  readonly expected: readonly ExpectedPaymentInput[];
  readonly receipts: readonly ReceiptInput[];
  readonly frozenOn?: IsoDate | undefined;
}): FixedIncomeValuation {
  const { terms, calendar, expected, receipts, frozenOn } = options;
  const principal = terms.principal.amount;
  const schedule = generateCashflowSchedule({ terms, calendar });
  const periods = schedule.ok ? schedule.value : [];

  const amountsOn = (date: IsoDate): { principal: Decimal; interest: Decimal } => {
    if (date < terms.startDate) return { principal: new Decimal(0), interest: new Decimal(0) };
    const earnedUntil = frozenOn !== undefined && frozenOn < date ? frozenOn : date;
    // Same receipts as the holder's flows: dated within the deposit's life, up to `date`.
    const counted = receipts.filter((receipt) => receipt.date >= terms.startDate && receipt.date <= date);
    const settled = (cashflowId: string) =>
      counted
        .filter((receipt) => receipt.cashflowId === cashflowId)
        .reduce((sum, receipt) => sum.plus(receipt.cash).plus(receipt.tax), new Decimal(0));
    let owed = earnedUntil < terms.maturityDate ? principal : new Decimal(0);
    let interest = calculateInterestInPeriods({ terms, calendar, periods, asOf: earnedUntil }).amount;
    for (const payment of expected) {
      if (payment.unadjustedDate > earnedUntil) continue;
      const outstanding = payment.amount.amount.minus(settled(payment.id));
      if (!outstanding.isPositive()) continue;
      if (payment.kind === "principal") owed = owed.plus(outstanding);
      else interest = interest.plus(outstanding);
    }
    return { principal: owed, interest };
  };
  const valueOn = (date: IsoDate): Decimal => {
    const amounts = amountsOn(date);
    return amounts.principal.plus(amounts.interest);
  };

  const cashReceivedByDate = (asOf: IsoDate): ReadonlyMap<IsoDate, Decimal> => {
    const byDate = new Map<IsoDate, Decimal>();
    for (const receipt of receipts) {
      if (receipt.date > asOf || receipt.date < terms.startDate) continue;
      byDate.set(receipt.date, (byDate.get(receipt.date) ?? new Decimal(0)).plus(receipt.cash));
    }
    return byDate;
  };

  return { terms, valueOn, amountsOn, cashReceivedByDate };
}

/** Money-weighted (XIRR) and time-weighted (TWR) returns, plus the value on `asOf`. */
export type FixedIncomeReturns = {
  readonly xirr: Result<Decimal, XirrError>;
  readonly twr: Result<{ readonly cumulative: Decimal; readonly annualized: Decimal | undefined }, TwrError>;
  readonly value: Money;
};

/**
 * Returns of one or more deposits in `currency` as of `asOf` (a position, an account, or a household's
 * holdings in that currency). Deposits in other currencies are ignored: mixing currencies needs the
 * exchange rate on each flow's date. The holder's flows are the principal put in on each start date
 * and the cash received; the value on `asOf` closes the series.
 */
export function calculateFixedIncomeReturns(options: {
  readonly valuations: readonly FixedIncomeValuation[];
  readonly currency: CurrencyCode;
  readonly asOf: IsoDate;
}): FixedIncomeReturns {
  const { valuations, asOf, currency } = options;
  const started = valuations.filter(
    ({ terms }) => terms.startDate <= asOf && terms.principal.currency === currency,
  );
  const totalValue = started.reduce((sum, valuation) => sum.plus(valuation.valueOn(asOf)), new Decimal(0));
  const value = createMoney(totalValue, currency);

  // Flows from the holder's side: principal in (negative), cash out to the holder (positive).
  const flowsByDate = new Map<IsoDate, Decimal>();
  const add = (date: IsoDate, amount: Decimal) => {
    flowsByDate.set(date, (flowsByDate.get(date) ?? new Decimal(0)).plus(amount));
  };
  for (const valuation of started) {
    add(valuation.terms.startDate, valuation.terms.principal.amount.negated());
    for (const [date, cash] of valuation.cashReceivedByDate(asOf)) add(date, cash);
  }

  const xirrFlows: DatedAmount[] = [...flowsByDate].map(([date, amount]) => ({ date, amount }));
  if (totalValue.isPositive()) xirrFlows.push({ date: asOf, amount: totalValue });
  const xirr = calculateXirr(xirrFlows);

  const dates = [...new Set([...flowsByDate.keys(), asOf])].filter((date) => date <= asOf).sort();
  const points: TwrPoint[] = dates.map((date) => {
    // Money into the holdings that day: principal in is positive, cash paid out to the holder negative.
    const flow = (flowsByDate.get(date) ?? new Decimal(0)).negated();
    // The value after the day's movements, minus those movements: tax withheld that day stays a loss.
    const valueAfter = started.reduce((sum, valuation) => sum.plus(valuation.valueOn(date)), new Decimal(0));
    return { date, valueBeforeFlow: valueAfter.minus(flow), flow };
  });
  const twr = calculateTwr(points);

  return { xirr, twr, value };
}

/** What happened to a settled deposit's money on a date, as fractions of its value (ADR-0028 §5). */
export type SettlementPoint = {
  readonly date: IsoDate;
  /** Reached the holder that day, or paid off their debts. */
  readonly cashFraction: Decimal;
  /** Still owed at the end of that day. */
  readonly remainingFraction: Decimal;
};

/**
 * A deposit at a failed institution once its split was confirmed: its value goes on as claims, and falls as
 * money arrives or a loss is recognised. `points` are in date order, the first on the resolution date.
 */
export function createSettledValuation(
  valuation: FixedIncomeValuation,
  points: readonly SettlementPoint[],
): FixedIncomeValuation {
  const remainingOn = (date: IsoDate): Decimal =>
    points.findLast((point) => point.date <= date)?.remainingFraction ?? new Decimal(1);
  return {
    ...valuation,
    valueOn: (date) => valuation.valueOn(date).times(remainingOn(date)),
    amountsOn: (date) => {
      const { principal, interest } = valuation.amountsOn(date);
      const remaining = remainingOn(date);
      return { principal: principal.times(remaining), interest: interest.times(remaining) };
    },
    cashReceivedByDate: (asOf) => {
      const byDate = new Map(valuation.cashReceivedByDate(asOf));
      const settledValue = valuation.valueOn(asOf);
      for (const { date, cashFraction } of points) {
        if (date > asOf || cashFraction.isZero()) continue;
        byDate.set(date, (byDate.get(date) ?? new Decimal(0)).plus(settledValue.times(cashFraction)));
      }
      return byDate;
    },
  };
}
