// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { addMonths, parseIsoDate } from "./iso-date";
import { type ScheduledMonth } from "./projection";
import { fromPercent } from "./rate";
import { simulateRollovers } from "./rollover-simulation";

const n = (value: string | number) => new Decimal(String(value));
const parsed = parseIsoDate("2026-12-28");
if (!parsed.ok) throw new Error("date");
const asOf = parsed.value;

/** 1,000 that matures after `maturity` months with 10 of interest, then nothing. */
const oneDeposit = (total: number, maturity = 1): ScheduledMonth[] =>
  Array.from({ length: total + 1 }, (_, index) => ({
    date: addMonths(asOf, index),
    held: n(index < maturity ? 1000 : 0),
    principal: n(index === maturity ? 1000 : 0),
    interest: n(index === maturity ? 10 : 0),
  }));
const totalAt = (simulation: ReturnType<typeof simulateRollovers>, index: number) =>
  simulation.points[index]?.total.toString();

describe("simulateRollovers", () => {
  it("renews principal and interest for a year at a time", () => {
    const simulation = simulateRollovers({
      months: oneDeposit(31),
      rate: fromPercent("10"),
      reinvestsInterest: true,
    });
    expect(totalAt(simulation, 0)).toBe("1000");
    expect(totalAt(simulation, 1)).toBe("1010");
    // Half a year into the first renewal: 1,010 × (1 + 10% / 2).
    expect(totalAt(simulation, 7)).toBe("1060.5");
    expect(totalAt(simulation, 13)).toBe("1111");
    // The second renewal starts with the interest of the first: 1,111 × 1.1.
    expect(totalAt(simulation, 25)).toBe("1222.1");
    expect(totalAt(simulation, 31)).toBe("1283.205");
  });

  it("renews only the principal when interest is collected", () => {
    const simulation = simulateRollovers({
      months: oneDeposit(25),
      rate: fromPercent("10"),
      reinvestsInterest: false,
    });
    // 1,000 renewed twice, plus 10 and twice 100 collected.
    expect(totalAt(simulation, 25)).toBe("1210");
    expect(simulation.sources.contractedInterest.toString()).toBe("10");
    expect(simulation.sources.rolloverInterest.toString()).toBe("200");
  });

  it("doesn't change a deposit before it matures", () => {
    const run = (percent: string) =>
      simulateRollovers({ months: oneDeposit(6, 6), rate: fromPercent(percent), reinvestsInterest: true });
    expect(totalAt(run("50"), 6)).toBe("1010");
    expect(totalAt(run("0"), 6)).toBe("1010");
  });

  it("shows today's money when there is inflation", () => {
    const { points } = simulateRollovers({
      months: oneDeposit(12),
      rate: fromPercent("0"),
      reinvestsInterest: true,
      inflation: fromPercent("1"),
    });
    expect(points[12]?.inTodaysMoney?.toFixed(6)).toBe("1000.000000");
    expect(points[12]?.total.toString()).toBe("1010");
  });

  it("adds up, and reinvesting never gives less than collecting", () => {
    const amount = fc.integer({ min: 0, max: 100_000 });
    fc.assert(
      fc.property(
        fc.array(fc.record({ principal: amount, interest: amount }), { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 0, max: 60 }),
        (flows, percent) => {
          const months = flows.map(({ principal, interest }, index) => ({
            date: addMonths(asOf, index),
            held: n(500),
            principal: n(index === 0 ? 0 : principal),
            interest: n(index === 0 ? 0 : interest),
          }));
          const run = (reinvestsInterest: boolean) =>
            simulateRollovers({ months, rate: fromPercent(String(percent)), reinvestsInterest });
          for (const { points, sources } of [run(true), run(false)]) {
            const sum = sources.today.plus(sources.contractedInterest).plus(sources.rolloverInterest);
            expect(
              sum
                .minus(points.at(-1)?.total ?? n(0))
                .abs()
                .lessThan("1e-20"),
            ).toBe(true);
          }
          const [reinvested, collected] = [run(true), run(false)].map(({ points }) => points.at(-1)?.total);
          expect(reinvested?.greaterThanOrEqualTo(collected ?? n(0))).toBe(true);
        },
      ),
    );
  });
});
