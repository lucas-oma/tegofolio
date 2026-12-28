// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { calculateGoalProgress } from "./goal-progress";
import { addDays, addMonths, parseIsoDate, type IsoDate } from "./iso-date";
import { createRate, fromPercent } from "./rate";

const day = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const n = (value: string | number) => new Decimal(String(value));
const asOf = day("2026-12-28");
const progress = (target: number, saved: number, targetDate: string) =>
  calculateGoalProgress({ target: n(target), saved: n(saved), asOf, targetDate: day(targetDate) });

describe("calculateGoalProgress", () => {
  it("divides what's missing between the months left", () => {
    // 900 missing in 9 whole months.
    const result = progress(1200, 300, "2027-09-28");
    expect(result).toMatchObject({ status: "saving", monthsLeft: 9 });
    expect(result.fraction.toString()).toBe("0.25");
    expect(result.remaining.toString()).toBe("900");
    expect(result.status === "saving" && result.monthlySaving.toString()).toBe("100");
  });

  it("counts only whole months", () => {
    expect(progress(100, 0, "2027-02-27")).toMatchObject({ status: "saving", monthsLeft: 1 });
    expect(progress(100, 0, "2027-01-27").status).toBe("under_a_month");
    expect(progress(100, 0, "2026-12-28").status).toBe("under_a_month");
  });

  it("says when it's reached, even after its date, and when the date passed without it", () => {
    expect(progress(100, 150, "2026-01-01")).toMatchObject({ status: "reached" });
    expect(progress(100, 150, "2030-01-01").fraction.toString()).toBe("1.5");
    expect(progress(100, 150, "2030-01-01").remaining.toString()).toBe("0");
    expect(progress(100, 50, "2026-12-27").status).toBe("past");
  });

  it("needs less when the money earns the return assumed, on what's saved and what's added", () => {
    const run = (saved: number, percent: string) =>
      calculateGoalProgress({
        target: n(500_000_000),
        saved: n(saved),
        asOf,
        targetDate: day("2030-12-31"),
        annualReturn: fromPercent(percent),
      });
    // The payment that takes 154,353,973 to 500,000,000 in 48 months at 6% a year.
    const result = run(154_353_973, "6");
    expect(result).toMatchObject({ status: "saving", monthsLeft: 48 });
    const monthly = n("1.06").pow(n(1).dividedBy(12));
    let money = n(154_353_973);
    for (let month = 0; month < 48; month += 1) {
      money = money.times(monthly).plus(result.status === "saving" ? result.monthlySaving : 0);
    }
    expect(money.toFixed(6)).toBe("500000000.000000");
    // What's there today doesn't change with a guess.
    expect(result.fraction.toString()).toBe(run(154_353_973, "0").fraction.toString());
    // 450 million at 6% passes 500 in four years on its own.
    expect(run(450_000_000, "6").status).toBe("on_track");
    expect(run(450_000_000, "0").status).toBe("saving");
  });

  it("is the same without a return as with zero", () => {
    const options = { target: n(1200), saved: n(300), asOf, targetDate: day("2027-09-28") };
    const zero = calculateGoalProgress({ ...options, annualReturn: createRate("0") });
    expect(JSON.stringify(zero)).toBe(JSON.stringify(calculateGoalProgress(options)));
  });

  it("saving that much each month reaches the goal, on time", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 20_000 }),
        fc.integer({ min: 0, max: 60 }),
        (target, saved, days, offset) => {
          const from = addDays(day("2026-01-01"), offset);
          const targetDate = addDays(from, days);
          const result = calculateGoalProgress({
            target: n(target),
            saved: n(saved),
            asOf: from,
            targetDate,
          });
          if (result.status !== "saving") return;
          expect(addMonths(from, result.monthsLeft) <= targetDate).toBe(true);
          expect(addMonths(from, result.monthsLeft + 1) > targetDate).toBe(true);
          const reached = result.monthlySaving.times(result.monthsLeft).plus(saved);
          expect(reached.minus(target).abs().lessThan("1e-20")).toBe(true);
        },
      ),
    );
  });
});
