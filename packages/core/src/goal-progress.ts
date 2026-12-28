// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { addMonths, type IsoDate } from "./iso-date";
import { type Rate } from "./rate";

/** How far a goal is, in the goal's currency (ADR-0041 §4). */
export type GoalProgress = {
  /** What's saved over the target: 1 is all of it, and it can be more. */
  readonly fraction: Decimal;
  /** Zero once it's reached. */
  readonly remaining: Decimal;
} &
  /** `on_track`: the return assumed is enough, without saving more. */
  (
    | { readonly status: "reached" | "on_track" | "under_a_month" | "past" }
    /** `monthlySaving` at the end of each of the whole months left reaches it. */
    | { readonly status: "saving"; readonly monthsLeft: number; readonly monthlySaving: Decimal }
  );

/** Compares what's saved with a target above zero. Exact; round only for display. */
export function calculateGoalProgress(options: {
  readonly target: Decimal;
  readonly saved: Decimal;
  readonly asOf: IsoDate;
  readonly targetDate: IsoDate;
  /** What the money is assumed to earn a year, from zero up. Nothing without it. */
  readonly annualReturn?: Rate | undefined;
}): GoalProgress {
  const { target, saved, asOf, targetDate, annualReturn } = options;
  const remaining = Decimal.max(target.minus(saved), 0);
  const base = { fraction: saved.dividedBy(target), remaining };
  if (remaining.isZero()) return { ...base, status: "reached" };
  if (targetDate < asOf) return { ...base, status: "past" };
  const monthsLeft = countWholeMonths(asOf, targetDate);
  if (monthsLeft === 0) return { ...base, status: "under_a_month" };
  if (annualReturn === undefined || annualReturn.isZero()) {
    return { ...base, status: "saving", monthsLeft, monthlySaving: remaining.dividedBy(monthsLeft) };
  }
  const monthlyFactor = annualReturn.plus(1).pow(new Decimal(1).dividedBy(12));
  const growth = monthlyFactor.pow(monthsLeft);
  const missing = target.minus(saved.times(growth));
  if (missing.lessThanOrEqualTo(0)) return { ...base, status: "on_track" };
  // What 1 saved at the end of every month becomes.
  const savedByOne = growth.minus(1).dividedBy(monthlyFactor.minus(1));
  return { ...base, status: "saving", monthsLeft, monthlySaving: missing.dividedBy(savedByOne) };
}

/** The most months that can be added to `from` without passing `until`. */
function countWholeMonths(from: IsoDate, until: IsoDate): number {
  const index = (date: IsoDate) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const months = index(until) - index(from);
  return addMonths(from, months) > until ? months - 1 : months;
}
