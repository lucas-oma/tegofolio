// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { addYears, parseIsoDate } from "./iso-date";
import { type ScheduledMonth } from "./projection";
import { createSeededRandom } from "./random";
import { createRate, fromPercent } from "./rate";
import { planRetirementYears, simulateRetirement, type RetirementAssumptions } from "./retirement-simulation";

const n = (value: string | number) => new Decimal(String(value));
const parsed = parseIsoDate("2026-12-28");
if (!parsed.ok) throw new Error("date");
const asOf = parsed.value;

const base: RetirementAssumptions = {
  yearsUntilRetirement: 0,
  yearsToLast: 10,
  yearlySpending: n(100),
  yearlyIncome: n(0),
  monthlySaving: n(0),
  annualReturn: createRate("0"),
  annualVolatility: createRate("0"),
  inflation: createRate("0"),
};
function run(
  growing: number,
  changes: Partial<RetirementAssumptions> = {},
  options: {
    readonly seed?: number;
    readonly runs?: number;
    readonly fixed?: number;
    readonly months?: readonly ScheduledMonth[];
  } = {},
) {
  const assumptions = { ...base, ...changes };
  return simulateRetirement({
    start: { growing: n(growing), fixed: n(options.fixed ?? 0) },
    months: options.months ?? [],
    dates: Array.from({ length: assumptions.yearsToLast + 1 }, (_, year) => addYears(asOf, year)),
    assumptions,
    runs: options.runs ?? 1,
    random: createSeededRandom(options.seed ?? 1),
  });
}
const lastOf = (simulation: ReturnType<typeof run>) => simulation.years.at(-1);

describe("simulateRetirement without surprises", () => {
  it("lasts exactly as long as the money does", () => {
    // 10 years of 100.
    expect(run(1000)).toMatchObject({ lastingRuns: 1, typicalEnd: undefined });
    expect(lastOf(run(1000))?.middle.toString()).toBe("0");
    // One less: the tenth year, which starts nine years from now, can't be paid.
    expect(run(999)).toMatchObject({ lastingRuns: 0, typicalEnd: addYears(asOf, 9) });
  });

  it("follows the formula for a payment at the start of every year", () => {
    // 100 a year for 10 years at 5% costs 100 × (1 − 1.05⁻¹⁰) / 0.05 × 1.05 = 810.78 today.
    const annualReturn = fromPercent("5");
    expect(run(811, { annualReturn }).lastingRuns).toBe(1);
    expect(run(810, { annualReturn }).lastingRuns).toBe(0);
  });

  it("spends at each year's prices, and shows today's money", () => {
    // Returns equal to inflation are the same as neither.
    const both = { annualReturn: fromPercent("7"), inflation: fromPercent("7") };
    expect(run(1000.01, both).lastingRuns).toBe(1);
    expect(run(999, both).lastingRuns).toBe(0);
    expect(run(1500, both).years[5]?.middle.toFixed(6)).toBe("1000.000000");
  });

  it("saves until they stop working, and counts other income after", () => {
    const { years } = run(0, {
      yearsUntilRetirement: 2,
      yearsToLast: 4,
      monthlySaving: n(10),
      yearlyIncome: n(40),
    });
    expect(years.map(({ middle }) => middle.toString())).toEqual(["0", "120", "240", "180", "120"]);
  });

  it("subtracts debts", () => {
    expect(run(1000, {}, { fixed: -1 }).lastingRuns).toBe(0);
  });

  it("counts a deposit before it pays, and its payment after", () => {
    const months = Array.from({ length: 25 }, (_, index): ScheduledMonth => ({
      date: asOf,
      held: n(index < 20 ? 300 : 0),
      principal: n(index === 20 ? 300 : 0),
      interest: n(index === 20 ? 30 : 0),
    }));
    const { years, lastingRuns } = run(50, { yearsToLast: 3 }, { months });
    // 350, then 250 (−50 and the deposit), then 180 with its interest, then 80.
    expect(years.map(({ middle }) => middle.toString())).toEqual(["350", "250", "180", "80"]);
    expect(lastingRuns).toBe(1);
  });
});

describe("simulateRetirement with good and bad years", () => {
  const uncertain = {
    yearsToLast: 30,
    annualReturn: fromPercent("5"),
    annualVolatility: fromPercent("12"),
  };

  it("gives the same with the same seed, and close to it with another", () => {
    const results = [1, 1, 2].map((seed) => run(1700, uncertain, { seed, runs: 1000 }));
    expect(JSON.stringify(results[0])).toBe(JSON.stringify(results[1]));
    expect(JSON.stringify(results[0])).not.toBe(JSON.stringify(results[2]));
    expect(Math.abs((results[0]?.lastingRuns ?? 0) - (results[2]?.lastingRuns ?? 0))).toBeLessThan(60);
  });

  it("earns the assumed return on average, with the assumed deviation", () => {
    const start = 1000;
    const outcomes = Array.from({ length: 4000 }, (_, seed) =>
      (
        lastOf(run(start, { ...uncertain, yearsToLast: 1, yearsUntilRetirement: 1 }, { seed }))?.middle ??
        n(0)
      )
        .dividedBy(start)
        .minus(1)
        .toNumber(),
    );
    const mean = outcomes.reduce((sum, value) => sum + value, 0) / outcomes.length;
    const variance = outcomes.reduce((sum, value) => sum + (value - mean) ** 2, 0) / outcomes.length;
    expect(mean).toBeCloseTo(0.05, 1);
    expect(Math.abs(mean - 0.05)).toBeLessThan(0.01);
    expect(Math.abs(Math.sqrt(variance) - 0.12)).toBeLessThan(0.01);
  });

  it("orders its cases, never goes below zero, and spending less never does worse", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5000 }),
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 1, max: 1000 }),
        (growing, spending, volatility, seed) => {
          const simulate = (yearlySpending: number) =>
            run(
              growing,
              {
                ...uncertain,
                yearlySpending: n(yearlySpending),
                annualVolatility: fromPercent(String(volatility)),
              },
              { seed, runs: 30 },
            );
          const result = simulate(spending);
          for (const { low, middle, high } of result.years) {
            expect(low.isNegative()).toBe(false);
            expect(low.lessThanOrEqualTo(middle) && middle.lessThanOrEqualTo(high)).toBe(true);
          }
          expect(simulate(spending / 2).lastingRuns).toBeGreaterThanOrEqual(result.lastingRuns);
        },
      ),
      { numRuns: 25 },
    );
  });
});

describe("planRetirementYears", () => {
  const plan = (date: string, retirementYear: number, lastYear: number) => {
    const from = parseIsoDate(date);
    if (!from.ok) throw new Error(date);
    const { yearsUntilRetirement, yearsToLast, dates } = planRetirementYears({
      asOf: from.value,
      retirementYear,
      lastYear,
    });
    expect(dates).toHaveLength(yearsToLast + 1);
    return [yearsUntilRetirement, yearsToLast];
  };

  it("counts to the nearest whole year", () => {
    // At the end of 2026, 2047 starts in 20 years; at its beginning, in 21.
    expect(plan("2026-12-28", 2047, 2080)).toEqual([20, 54]);
    expect(plan("2026-01-02", 2047, 2080)).toEqual([21, 55]);
  });

  it("starts now for someone who already stopped, with at least a year", () => {
    expect(plan("2026-12-28", 2010, 2030)).toEqual([0, 4]);
    expect(plan("2026-12-28", 2026, 2026)).toEqual([0, 1]);
  });
});
