// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode } from "@tego/core";
import { describe, expect, it } from "vitest";

import { parseAssumptions, parseTermMonths, type AssumptionDraft } from "./projection-assumptions";

const empty: AssumptionDraft = { annualReturn: "", monthlySaving: "", propertyChange: "", inflation: "" };
const parse = (draft: Partial<AssumptionDraft>, formatLocale = "es-PY") => {
  const currency = parseCurrencyCode("PYG");
  if (!currency.ok) throw new Error("PYG");
  const { assumptions, invalid } = parseAssumptions(
    { ...empty, ...draft },
    { currency: currency.value, formatLocale },
  );
  const { annualReturn, propertyChange, monthlySaving, inflation } = assumptions;
  return {
    values: [annualReturn, monthlySaving, propertyChange, inflation].map((value) => value?.toString()),
    invalid: [...invalid],
  };
};

describe("parseAssumptions", () => {
  it("reads numbers as typed in each language, negative changes included", () => {
    const values = ["0.085", "1500000", "-0.025", "0.04"];
    expect(
      parse({ annualReturn: "8,5", monthlySaving: "1.500.000", propertyChange: "-2,5", inflation: "4" }),
    ).toEqual({ values, invalid: [] });
    expect(
      parse(
        { annualReturn: "8.5", monthlySaving: "1,500,000", propertyChange: "-2.5", inflation: "4" },
        "en-US",
      ),
    ).toEqual({ values, invalid: [] });
  });

  it("counts what's empty as zero, without inflation", () => {
    expect(parse({})).toEqual({ values: ["0", "0", "0", undefined], invalid: [] });
  });

  it("names what isn't valid", () => {
    expect(
      parse({
        annualReturn: "x",
        monthlySaving: "-5",
        propertyChange: "-100",
        inflation: "100",
      }).invalid.sort(),
    ).toEqual(["annualReturn", "inflation", "monthlySaving", "propertyChange"]);
  });
});

describe("parseTermMonths", () => {
  it("reads whole months, a year when empty", () => {
    expect(["1", " 18 ", "120", ""].map(parseTermMonths)).toEqual([1, 18, 120, 12]);
  });

  it.each(["0", "121", "-6", "1.5", "1,5", "x"])("refuses %s", (text) => {
    expect(parseTermMonths(text)).toBe("invalid");
  });
});
