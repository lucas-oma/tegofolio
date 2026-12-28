// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { parseIsoDate } from "./iso-date";
import { planScheduledMoney, type ProjectionAssumptions } from "./projection";
import { createRate, fromPercent } from "./rate";
import { calculateRetirementTarget, planRetirement } from "./retirement";

const n = (value: string | number) => new Decimal(String(value));
const parsed = parseIsoDate("2026-12-28");
if (!parsed.ok) throw new Error("date");
const months = planScheduledMoney({ holdings: [], asOf: parsed.value, months: 240 });
const assumptions: ProjectionAssumptions = {
  annualReturn: createRate("0"),
  propertyChange: createRate("0"),
  monthlySaving: n(0),
};
const plan = (growing: number, target: number, changes: Partial<ProjectionAssumptions> = {}) =>
  planRetirement({
    start: { growing: n(growing), fixed: n(0) },
    months,
    assumptions: { ...assumptions, ...changes },
    target: n(target),
  });

describe("calculateRetirementTarget", () => {
  const target = (spending: number, income: number, percent: string) =>
    calculateRetirementTarget({
      yearlySpending: n(spending),
      yearlyIncome: n(income),
      withdrawalRate: fromPercent(percent),
    }).toString();

  it("is what covers a year's spending when that part is taken out", () => {
    // 5% of 2,000 is 100.
    expect(target(100, 0, "5")).toBe("2000");
    expect(target(100, 0, "4")).toBe("2500");
  });

  it("counts other income first", () => {
    expect(target(100, 40, "5")).toBe("1200");
    expect(target(100, 150, "5")).toBe("0");
  });
});

describe("planRetirement", () => {
  it("finds the first month with enough", () => {
    // 100 a month: 1,000 reaches 2,000 after ten.
    const { reached } = plan(1000, 2000, { monthlySaving: n(100) });
    expect(reached).toMatchObject({ monthsAhead: 10 });
    expect(reached?.point.total.toString()).toBe("2000");
  });

  it("is today when there's already enough, and never when it isn't reached", () => {
    expect(plan(2000, 2000).reached?.monthsAhead).toBe(0);
    expect(plan(1000, 2000).reached).toBeUndefined();
  });

  it("compares in today's money when there's inflation", () => {
    const changes = { monthlySaving: n(100), inflation: fromPercent("10") };
    const { reached } = plan(1000, 2000, changes);
    expect(reached?.monthsAhead).toBeGreaterThan(10);
    expect(reached?.point.inTodaysMoney?.greaterThanOrEqualTo(2000)).toBe(true);
    // Growing exactly as much as prices never gets closer.
    expect(
      plan(1000, 2000, { annualReturn: fromPercent("10"), inflation: fromPercent("10") }).reached,
    ).toBeUndefined();
  });

  it("subtracts debts", () => {
    const { reached } = planRetirement({
      start: { growing: n(2000), fixed: n(-500) },
      months,
      assumptions: { ...assumptions, monthlySaving: n(100) },
      target: n(2000),
    });
    expect(reached?.monthsAhead).toBe(5);
  });

  it("saving more never takes longer", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 5000 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 15 }),
        (growing, saving, more, percent) => {
          const monthsWith = (monthlySaving: number) =>
            plan(growing, 6000, {
              monthlySaving: n(monthlySaving),
              annualReturn: fromPercent(String(percent)),
            }).reached?.monthsAhead ?? Number.POSITIVE_INFINITY;
          expect(monthsWith(saving + more)).toBeLessThanOrEqual(monthsWith(saving));
        },
      ),
      { numRuns: 25 },
    );
  });
});
