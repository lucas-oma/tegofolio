// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createRetirementPlanSchema } from "./retirement-plan-schemas";

const plan = {
  retirementYear: "2047",
  lastYear: "2080",
  currency: "PYG",
  yearlySpending: "120000000",
  yearlyIncome: "0",
  monthlySaving: "0",
  annualReturn: "0.08",
  annualVolatility: "0.12",
  inflation: "-0.01",
};
const accepts = (changes: Partial<typeof plan>) =>
  createRetirementPlanSchema(2026).safeParse({ ...plan, ...changes }).success;

describe("createRetirementPlanSchema", () => {
  it("accepts a plan, also of someone who already stopped working", () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ retirementYear: "2010" })).toBe(true);
  });

  it.each([
    { retirementYear: "47" },
    { lastYear: "2046" },
    { retirementYear: "2010", lastYear: "2025" },
    { lastYear: "2127" },
    { currency: "guarani" },
    { yearlySpending: "0" },
    { yearlyIncome: "-1" },
    { annualReturn: "1" },
    { annualVolatility: "-0.1" },
  ])("refuses %j", (changes) => {
    expect(accepts(changes)).toBe(false);
  });
});
