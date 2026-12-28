// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { parseIsoDate, type IsoDate } from "./iso-date";
import {
  planScheduledMoney,
  projectNetWorth,
  type ProjectionAssumptions,
  type ScheduledHolding,
  type ScheduledMonth,
} from "./projection";
import { createRate, fromPercent } from "./rate";

const day = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const n = (value: string | number) => new Decimal(String(value));
const asOf = day("2026-01-31");

const nothing = (months: number): readonly ScheduledMonth[] =>
  planScheduledMoney({ holdings: [], asOf, months });
const start = { growing: n(0), property: n(0), fixed: n(0) };
const assumptions: ProjectionAssumptions = {
  annualReturn: createRate("0"),
  propertyChange: createRate("0"),
  monthlySaving: n(0),
};

/** 1,200 at 12% a year paid monthly (12 a month) for three months, accruing evenly between the dates given. */
const deposit: ScheduledHolding = {
  valueOn: (date) =>
    n(1200).plus(
      [day("2026-02-28"), day("2026-03-31"), day("2026-04-30")].filter((end) => end <= date).length * 12,
    ),
  payments: [
    { date: day("2026-02-28"), kind: "coupon", amount: n(12) },
    { date: day("2026-03-31"), kind: "coupon", amount: n(12) },
    { date: day("2026-05-04"), kind: "coupon", amount: n(12) },
    { date: day("2026-05-04"), kind: "principal", amount: n(1200) },
  ],
};

describe("planScheduledMoney", () => {
  it("counts months from today without drifting after a short one", () => {
    expect(nothing(3).map(({ date }) => date)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
  });

  it("holds what was earned until its payment arrives, even when it's paid late in another month", () => {
    const months = planScheduledMoney({ holdings: [deposit], asOf, months: 4 });
    expect(months.map(({ held, principal, interest }) => [held, principal, interest].map(String))).toEqual([
      ["1200", "0", "0"],
      ["1200", "0", "12"],
      ["1200", "0", "12"],
      ["1212", "0", "0"],
      ["0", "1200", "12"],
    ]);
  });

  it("keeps what is owed since before today, and ignores payments already due", () => {
    const owed: ScheduledHolding = {
      valueOn: () => n(50),
      payments: [{ date: day("2026-01-10"), kind: "principal", amount: n(50) }],
    };
    const months = planScheduledMoney({ holdings: [owed], asOf, months: 2 });
    expect(months.map(({ held }) => held.toString())).toEqual(["50", "50", "50"]);
    expect(months.every(({ principal, interest }) => principal.plus(interest).isZero())).toBe(true);
  });
});

describe("projectNetWorth", () => {
  const last = (projection: ReturnType<typeof projectNetWorth>) => projection.points.at(-1);

  it("grows at the yearly return: 1,000 at 10% is 1,100 after a year and 1,210 after two", () => {
    const { points } = projectNetWorth({
      start: { ...start, growing: n(1000) },
      months: nothing(24),
      assumptions: { ...assumptions, annualReturn: fromPercent("10") },
    });
    expect(points[12]?.total.toFixed(10)).toBe("1100.0000000000");
    expect(points[24]?.total.toFixed(10)).toBe("1210.0000000000");
  });

  it("adds savings at the end of each month, as the formula for regular payments says", () => {
    // A monthly return of 1%: 100 a month for 12 months is 100 × (1.01^12 − 1) / 0.01 = 1,268.25.
    const projection = projectNetWorth({
      start,
      months: nothing(12),
      assumptions: {
        ...assumptions,
        annualReturn: createRate(n("1.01").pow(12).minus(1)),
        monthlySaving: n(100),
      },
    });
    expect(last(projection)?.total.toFixed(2)).toBe("1268.25");
    expect(projection.sources.savings.toString()).toBe("1200");
    expect(projection.sources.growth.toFixed(2)).toBe("68.25");
  });

  it("moves deposit payments to the money that grows, from the following month", () => {
    const projection = projectNetWorth({
      start,
      months: planScheduledMoney({ holdings: [deposit], asOf, months: 4 }),
      assumptions: { ...assumptions, annualReturn: createRate(n("1.01").pow(12).minus(1)) },
    });
    // 12 earns three months and 12 earns two: 12 × 1.01³ + 12 × 1.01² + 1,212.
    expect(last(projection)?.total.toFixed(4)).toBe(
      n(12)
        .times(n("1.01").pow(3))
        .plus(n(12).times(n("1.01").pow(2)))
        .plus(1212)
        .toFixed(4),
    );
    expect(projection.sources.depositInterest.toString()).toBe("36");
  });

  it("changes property apart, and leaves debts and the like as they are", () => {
    const projection = projectNetWorth({
      start: { growing: n(0), property: n(100_000), fixed: n(-30_000) },
      months: nothing(12),
      assumptions: { ...assumptions, annualReturn: fromPercent("50"), propertyChange: fromPercent("-2") },
    });
    expect(last(projection)?.total.toFixed(6)).toBe("68000.000000");
    expect(projection.sources.property.toFixed(6)).toBe("-2000.000000");
  });

  it("shows today's money when there is inflation", () => {
    const { points } = projectNetWorth({
      start: { ...start, growing: n(1100) },
      months: nothing(12),
      assumptions: { ...assumptions, inflation: fromPercent("10") },
    });
    expect(points[0]?.inTodaysMoney?.toString()).toBe("1100");
    expect(points[12]?.inTodaysMoney?.toFixed(6)).toBe("1000.000000");
    expect(points[12]?.total.toString()).toBe("1100");
    expect(projectNetWorth({ start, months: nothing(1), assumptions }).points[1]?.inTodaysMoney).toBe(
      undefined,
    );
  });

  it("starts at today's net worth, and its parts always add up to the end", () => {
    const amount = fc.integer({ min: 0, max: 1_000_000 }).map(n);
    const percent = fc.integer({ min: -50, max: 50 }).map((value) => fromPercent(String(value)));
    fc.assert(
      fc.property(
        amount,
        amount,
        amount,
        amount,
        percent,
        percent,
        (growing, property, debt, saving, a, b) => {
          const months = planScheduledMoney({ holdings: [deposit], asOf, months: 18 });
          const { points, sources } = projectNetWorth({
            start: { growing, property, fixed: debt.negated() },
            months,
            assumptions: { annualReturn: a, propertyChange: b, monthlySaving: saving },
          });
          const today = growing.plus(property).minus(debt).plus(1200);
          expect(points[0]?.total.toString()).toBe(today.toString());
          const parts = [sources.savings, sources.depositInterest, sources.growth, sources.property];
          const sum = parts.reduce((total, part) => total.plus(part), sources.today);
          expect(
            sum
              .minus(points.at(-1)?.total ?? n(0))
              .abs()
              .lessThan("1e-20"),
          ).toBe(true);
        },
      ),
    );
  });
});
