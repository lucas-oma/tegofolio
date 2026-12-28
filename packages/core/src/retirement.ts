// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import {
  projectNetWorth,
  type Projection,
  type ProjectionAssumptions,
  type ProjectionPoint,
  type ScheduledMonth,
} from "./projection";
import { type Rate } from "./rate";

/**
 * The money that covers a year's spending when `withdrawalRate` of it is taken out, after other income such as
 * a pension (ADR-0041 §5). Everything in today's money.
 */
export function calculateRetirementTarget(options: {
  readonly yearlySpending: Decimal;
  readonly yearlyIncome: Decimal;
  /** Above zero. */
  readonly withdrawalRate: Rate;
}): Decimal {
  const { yearlySpending, yearlyIncome, withdrawalRate } = options;
  return Decimal.max(yearlySpending.minus(yearlyIncome), 0).dividedBy(withdrawalRate);
}

export type RetirementPlan = {
  /** The first month with enough; `undefined` when none of the months has it. */
  readonly reached: { readonly monthsAhead: number; readonly point: ProjectionPoint } | undefined;
  /** Until that month, or all of them. */
  readonly projection: Projection;
};

/**
 * When the money there is, projected with a person's assumptions, gets to `target`. Property isn't part of it:
 * a home isn't spent. With inflation assumed, both are compared in today's money.
 */
export function planRetirement(options: {
  readonly start: { readonly growing: Decimal; readonly fixed: Decimal };
  /** From `planScheduledMoney`: today first. */
  readonly months: readonly ScheduledMonth[];
  readonly assumptions: ProjectionAssumptions;
  readonly target: Decimal;
}): RetirementPlan {
  const { months, assumptions, target } = options;
  const start = { ...options.start, property: new Decimal(0) };
  const projection = projectNetWorth({ start, months, assumptions });
  const monthsAhead = projection.points.findIndex(({ total, inTodaysMoney }) =>
    (inTodaysMoney ?? total).greaterThanOrEqualTo(target),
  );
  const point = projection.points[monthsAhead];
  if (point === undefined) return { reached: undefined, projection };
  return {
    reached: { monthsAhead, point },
    projection: projectNetWorth({ start, months: months.slice(0, monthsAhead + 1), assumptions }),
  };
}
