// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseCurrencyCode } from "./currency";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { findPossibleSplit } from "./possible-split";

const usd = parseCurrencyCode("USD");
if (!usd.ok) throw new Error("USD");
const currency = usd.value;
const day = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};

type Quoted = readonly [date: string, price: string, isManual?: boolean];

const find = (
  prices: readonly Quoted[],
  options: { splits?: string[]; since?: string; asOf?: string } = {},
) => {
  const found = findPossibleSplit({
    prices: prices.map(([date, price, isManual = false]) => ({
      date: day(date),
      price: createMoney(price, currency),
      isManual,
    })),
    splitDates: (options.splits ?? []).map(day),
    since: day(options.since ?? "2026-01-01"),
    asOf: day(options.asOf ?? "2026-12-26"),
  });
  return found && [found.date, found.before.amount.toString(), found.after.amount.toString()];
};

describe("findPossibleSplit", () => {
  it.each([
    ["halves", "50"],
    ["doubles", "200"],
    ["falls to a tenth", "10"],
  ])("asks when the price %s", (_name, after) => {
    expect(
      find([
        ["2026-06-02", after],
        ["2026-06-01", "100"],
      ]),
    ).toEqual(["2026-06-02", "100", after]);
  });

  it.each(["50.01", "199.99", "100"])("doesn't ask when 100 becomes %s", (after) => {
    expect(
      find([
        ["2026-06-01", "100"],
        ["2026-06-02", after],
      ]),
    ).toBeUndefined();
  });

  it("doesn't ask when the split is recorded, even some days away", () => {
    const prices: Quoted[] = [
      ["2026-06-10", "50"],
      ["2026-06-09", "100"],
    ];
    expect(find(prices, { splits: ["2026-06-10"] })).toBeUndefined();
    expect(find(prices, { splits: ["2026-06-02"] })).toBeUndefined();
    expect(find(prices, { splits: ["2026-06-17"] })).toBeUndefined();
    expect(find(prices, { splits: ["2026-06-01"] })).toBeDefined();
    expect(find(prices, { splits: ["2026-06-18"] })).toBeDefined();
  });

  it("ignores jumps the units already count, later ones and typed prices", () => {
    const prices: Quoted[] = [
      ["2026-06-10", "50"],
      ["2026-06-09", "100"],
    ];
    expect(find(prices, { since: "2026-06-10" })).toBeUndefined();
    expect(find(prices, { since: "2026-06-09" })).toBeDefined();
    expect(find(prices, { asOf: "2026-06-09" })).toBeUndefined();
    expect(
      find([
        ["2026-06-10", "50", true],
        ["2026-06-09", "100"],
      ]),
    ).toBeUndefined();
  });

  it("finds the latest one, and an earlier one if the latest is recorded", () => {
    const prices: Quoted[] = [
      ["2026-08-02", "20"],
      ["2026-08-01", "50"],
      ["2026-06-02", "50"],
      ["2026-06-01", "100"],
    ];
    expect(find(prices)).toEqual(["2026-08-02", "50", "20"]);
    expect(find(prices, { splits: ["2026-08-02"] })).toEqual(["2026-06-02", "100", "50"]);
  });

  it("can't compare with a price of zero, or with nothing", () => {
    expect(
      find([
        ["2026-06-02", "50"],
        ["2026-06-01", "0"],
      ]),
    ).toBeUndefined();
    expect(find([["2026-06-02", "50"]])).toBeUndefined();
    expect(find([])).toBeUndefined();
  });
});
