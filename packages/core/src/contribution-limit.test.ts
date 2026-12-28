// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { calculateContributionRoom, type ContributionLimit } from "./contribution-limit";
import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createMoney } from "./money";

const n = (value: number) => new Decimal(value);
const currency = parseCurrencyCode("USD");
if (!currency.ok) throw new Error("currency");
const limit: ContributionLimit = {
  id: "example",
  planTypes: ["example_a", "example_b"],
  years: [
    {
      year: 2027,
      amount: createMoney("1000", currency.value),
      ageExtras: [
        { fromAge: 50, toAge: 59, amount: n(100) },
        { fromAge: 60, toAge: 63, amount: n(150) },
        { fromAge: 64, amount: n(100) },
      ],
      source: { url: "https://example.org" },
    },
  ],
};
const room = (birthYear: number | undefined, contributions: readonly number[] = [], year = 2027) =>
  calculateContributionRoom({ limit, year, birthYear, contributions: contributions.map(n) });

describe("calculateContributionRoom", () => {
  it("adds up everything put in, and says what's left", () => {
    const result = room(1990, [300, 250]);
    expect([result?.limit, result?.contributed, result?.left, result?.excess].map(String)).toEqual([
      "1000",
      "550",
      "450",
      "0",
    ]);
  });

  it("says how much is over the limit", () => {
    const result = room(1990, [900, 300]);
    expect([result?.left, result?.excess].map(String)).toEqual(["0", "200"]);
  });

  it.each([
    [1978, "1000"], // 49 by the end of 2027
    [1977, "1100"], // 50
    [1968, "1100"], // 59
    [1967, "1150"], // 60
    [1964, "1150"], // 63
    [1963, "1100"], // 64
  ])("born in %i, the limit is %s", (birthYear, expected) => {
    expect(room(birthYear)?.limit.toString()).toBe(expected);
  });

  it("uses the lowest limit without an age, and says it's needed", () => {
    expect(room(undefined)).toMatchObject({ isAgeNeeded: true });
    expect(room(undefined)?.limit.toString()).toBe("1000");
    expect(room(1990)?.isAgeNeeded).toBe(false);
  });

  it("knows nothing about a year without a limit", () => {
    expect(room(1990, [100], 2028)).toBeUndefined();
  });

  it("what's left minus what's over is always the limit minus what was put in", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(2000)), fc.integer({ min: 1930, max: 2010 }), (amounts, birthYear) => {
        const result = room(birthYear, amounts);
        if (result === undefined) throw new Error("no room");
        expect(result.left.minus(result.excess).toString()).toBe(
          result.limit.minus(result.contributed).toString(),
        );
        expect(result.left.isZero() || result.excess.isZero()).toBe(true);
      }),
    );
  });
});
