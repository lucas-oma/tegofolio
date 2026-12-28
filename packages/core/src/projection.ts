// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { addMonths, type IsoDate } from "./iso-date";
import { type CashflowKind } from "./ledger-vocabulary";
import { type Rate } from "./rate";

/** Something with known future payments, such as a deposit valued from its terms. One currency for all. */
export type ScheduledHolding = {
  /** Everything it has been worth by `date`: principal and interest earned, paid out since today or not. */
  valueOn(date: IsoDate): Decimal;
  /** When each payment reaches the holder. */
  readonly payments: readonly {
    readonly date: IsoDate;
    readonly kind: CashflowKind;
    readonly amount: Decimal;
  }[];
};

/** What scheduled holdings are worth at the end of a month, and what they paid during it. */
export type ScheduledMonth = {
  readonly date: IsoDate;
  /** Still in the holdings, after that month's payments. */
  readonly held: Decimal;
  readonly principal: Decimal;
  readonly interest: Decimal;
};

const sum = (values: readonly Decimal[]): Decimal =>
  values.reduce((total, value) => total.plus(value), new Decimal(0));
const sumAmounts = (payments: ScheduledHolding["payments"]): Decimal =>
  sum(payments.map(({ amount }) => amount));

/** Adds up holdings with known payments: today first, then each of the next `months` months. */
export function planScheduledMoney(options: {
  readonly holdings: readonly ScheduledHolding[];
  readonly asOf: IsoDate;
  readonly months: number;
}): readonly ScheduledMonth[] {
  const { asOf, months } = options;
  const dates = Array.from({ length: months + 1 }, (_, index) => addMonths(asOf, index));
  const byHolding = options.holdings.map((holding) => {
    const ahead = holding.payments.filter(({ date }) => date > asOf);
    const lastDate = ahead.reduce((latest, { date }) => (date > latest ? date : latest), asOf);
    const paidBetween = (after: IsoDate, until: IsoDate) =>
      ahead.filter(({ date }) => date > after && date <= until);
    // Nothing changes after the last payment, so it's valued only until then.
    let afterLast: Decimal | undefined;
    return dates.map((date, index) => {
      const paid = paidBetween(dates[index - 1] ?? asOf, date);
      const received = {
        principal: sumAmounts(paid.filter(({ kind }) => kind === "principal")),
        interest: sumAmounts(paid.filter(({ kind }) => kind === "coupon")),
      };
      if (afterLast !== undefined) return { held: afterLast, ...received };
      const held = holding.valueOn(date).minus(sumAmounts(paidBetween(asOf, date)));
      if (date >= lastDate) afterLast = held;
      return { held, ...received };
    });
  });
  return dates.map((date, index) => ({
    date,
    held: sum(byHolding.flatMap((holding) => holding[index]?.held ?? [])),
    principal: sum(byHolding.flatMap((holding) => holding[index]?.principal ?? [])),
    interest: sum(byHolding.flatMap((holding) => holding[index]?.interest ?? [])),
  }));
}

/** What a person assumes about the future. Rates are yearly and above −100%. */
export type ProjectionAssumptions = {
  /** Of everything that isn't scheduled or property. */
  readonly annualReturn: Rate;
  readonly propertyChange: Rate;
  /** Added at the end of each month. */
  readonly monthlySaving: Decimal;
  /** To show the result in today's money. */
  readonly inflation?: Rate | undefined;
};

export type ProjectionPoint = {
  readonly date: IsoDate;
  readonly total: Decimal;
  /** What the total would buy at today's prices; `undefined` without an assumed inflation. */
  readonly inTodaysMoney: Decimal | undefined;
};

/** Where the last point comes from. The parts add up to it. */
export type ProjectionSources = {
  readonly today: Decimal;
  readonly savings: Decimal;
  readonly depositInterest: Decimal;
  readonly growth: Decimal;
  readonly property: Decimal;
};

export type Projection = { readonly points: readonly ProjectionPoint[]; readonly sources: ProjectionSources };

/**
 * Net worth month by month under a person's assumptions (ADR-0041 §2). Payments and savings join the money that
 * grows at the end of their month, and start earning the month after. Exact; round only for display.
 */
export function projectNetWorth(options: {
  readonly start: {
    /** Earns the assumed return. */
    readonly growing: Decimal;
    readonly property: Decimal;
    /** Stays as it is; negative when debts are larger. */
    readonly fixed: Decimal;
  };
  /** From `planScheduledMoney`: today first. */
  readonly months: readonly ScheduledMonth[];
  readonly assumptions: ProjectionAssumptions;
}): Projection {
  const { start, months, assumptions } = options;
  const monthly = (yearly: Rate) => new Decimal(1).plus(yearly).pow(new Decimal(1).dividedBy(12));
  const growthFactor = monthly(assumptions.annualReturn);
  const propertyFactor = monthly(assumptions.propertyChange);
  const inflationFactor = assumptions.inflation === undefined ? undefined : monthly(assumptions.inflation);

  let { growing, property } = start;
  let savings = new Decimal(0);
  let growth = new Decimal(0);
  let received = new Decimal(0);
  let priceLevel = new Decimal(1);
  const points = months.map((month, index): ProjectionPoint => {
    if (index > 0) {
      const paid = month.principal.plus(month.interest);
      const grown = growing.times(growthFactor);
      growth = growth.plus(grown).minus(growing);
      growing = grown.plus(paid).plus(assumptions.monthlySaving);
      savings = savings.plus(assumptions.monthlySaving);
      received = received.plus(paid);
      property = property.times(propertyFactor);
      priceLevel = priceLevel.times(inflationFactor ?? 1);
    }
    const total = growing.plus(property).plus(start.fixed).plus(month.held);
    return {
      date: month.date,
      total,
      inTodaysMoney: inflationFactor === undefined ? undefined : total.dividedBy(priceLevel),
    };
  });

  const heldToday = months[0]?.held ?? new Decimal(0);
  const heldAtEnd = months.at(-1)?.held ?? new Decimal(0);
  return {
    points,
    sources: {
      today: start.growing.plus(start.property).plus(start.fixed).plus(heldToday),
      savings,
      depositInterest: heldAtEnd.plus(received).minus(heldToday),
      growth,
      property: property.minus(start.property),
    },
  };
}
