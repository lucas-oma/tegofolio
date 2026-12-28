// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "./decimal";
import { type ProjectionPoint, type ScheduledMonth } from "./projection";
import { type Rate } from "./rate";

const MONTHS_PER_YEAR = 12;

/** Where the last point comes from. The parts add up to it. */
export type RolloverSources = {
  readonly today: Decimal;
  /** What the deposits pay until they mature. */
  readonly contractedInterest: Decimal;
  readonly rolloverInterest: Decimal;
};

export type RolloverSimulation = {
  readonly points: readonly ProjectionPoint[];
  readonly sources: RolloverSources;
};

/**
 * What deposits in one currency would become if everything they return were renewed again and again for
 * `termMonths` at `rate`, a yearly one (ADR-0041 §3). Interest is paid at the end of each renewal. Each payment starts its own renewal at the end of its month. When interest isn't
 * reinvested, it's collected and earns nothing, but it still counts. Exact; round only for display.
 */
export function simulateRollovers(options: {
  /** From `planScheduledMoney`: today first. */
  readonly months: readonly ScheduledMonth[];
  readonly rate: Rate;
  /** How long each renewal lasts, in whole months. */
  readonly termMonths: number;
  readonly reinvestsInterest: boolean;
  /** To show the result in today's money. */
  readonly inflation?: Rate | undefined;
}): RolloverSimulation {
  const { months, rate, termMonths, reinvestsInterest, inflation } = options;
  const monthlyInflation =
    inflation === undefined
      ? undefined
      : new Decimal(1).plus(inflation).pow(new Decimal(1).dividedBy(MONTHS_PER_YEAR));

  const calculateEarned = (amount: Decimal, age: number) =>
    amount.times(rate).times(age).dividedBy(MONTHS_PER_YEAR);
  // Rollovers that start a whole number of terms apart finish together, so they're kept as one amount.
  const amounts = Array.from({ length: termMonths }, () => new Decimal(0));
  let collected = new Decimal(0);
  let received = new Decimal(0);
  let priceLevel = new Decimal(1);
  const points = months.map(({ date, held, principal, interest }, index): ProjectionPoint => {
    if (index > 0) {
      const current = index % termMonths;
      const finishing = amounts[current] ?? new Decimal(0);
      const paid = interest.plus(calculateEarned(finishing, termMonths));
      amounts[current] = finishing.plus(principal).plus(reinvestsInterest ? paid : 0);
      if (!reinvestsInterest) collected = collected.plus(paid);
      received = received.plus(principal).plus(interest);
      priceLevel = priceLevel.times(monthlyInflation ?? 1);
    }
    const total = amounts.reduce((sum, amount, startMonth) => {
      const age = (((index - startMonth) % termMonths) + termMonths) % termMonths;
      return sum.plus(amount).plus(calculateEarned(amount, age));
    }, held.plus(collected));
    return {
      date,
      total,
      inTodaysMoney: monthlyInflation === undefined ? undefined : total.dividedBy(priceLevel),
    };
  });

  const today = months[0]?.held ?? new Decimal(0);
  const agreed = (months.at(-1)?.held ?? new Decimal(0)).plus(received);
  return {
    points,
    sources: {
      today,
      contractedInterest: agreed.minus(today),
      rolloverInterest: (points.at(-1)?.total ?? new Decimal(0)).minus(agreed),
    },
  };
}
