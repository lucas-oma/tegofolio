// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { calculateGoalProgress } from "./goal-progress";
import { addDays, addMonths, parseIsoDate, type IsoDate } from "./iso-date";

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
