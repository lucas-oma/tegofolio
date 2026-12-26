// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { addDays, parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { calculatePriceRisk, createGrowthSeries } from "./price-risk";

const parsedUsd = parseCurrencyCode("USD");
if (!parsedUsd.ok) throw new Error("USD");
const currency = parsedUsd.value;
const usd = (amount: string) => createMoney(amount, currency);
const parsedStart = parseIsoDate("2026-01-01");
if (!parsedStart.ok) throw new Error("start");
const start = parsedStart.value;
const on = (days: number): IsoDate => addDays(start, days);
const daily = (levels: readonly string[], step = 1) =>
  levels.map((level, index) => ({ date: on(index * step), level: new Decimal(level) }));
const grow = (options: Partial<Parameters<typeof createGrowthSeries>[0]>) =>
  createGrowthSeries({
    currency,
    opening: { date: start, quantity: new Decimal(10), cost: undefined },
    entries: [],
    income: [],
    prices: [],
    asOf: on(1000),
    ...options,
  }).map(({ level }) => level.toDecimalPlaces(10).toString());
const price = (days: number, amount: string) => ({ date: on(days), price: usd(amount), isManual: false });

describe("createGrowthSeries", () => {
  it("follows the price from 1, whatever the order, from the day it was held", () => {
    expect(grow({ prices: [price(2, "121"), price(1, "110"), price(0, "100"), price(-5, "7")] })).toEqual([
      "1",
      "1.1",
      "1.21",
    ]);
  });

  it("a split isn't a fall", () => {
    const entries = [{ type: "split", date: on(1), ratio: new Decimal(2) } as const];
    expect(grow({ prices: [price(0, "100"), price(1, "50")], entries })).toEqual(["1", "1"]);
  });

  it("a dividend counts as if it stayed invested", () => {
    // 10 units paid 50: 5 each. The price fell by the same.
    const income = [{ type: "dividend", date: on(1), amount: usd("50") } as const];
    expect(grow({ prices: [price(0, "100"), price(1, "95")], income })).toEqual(["1", "1"]);
  });
});

describe("calculatePriceRisk", () => {
  it("finds the largest fall from a high to the low after it", () => {
    const levels = [...Array.from({ length: 98 }, () => "100"), "120", "90", "110", "99"];
    const risk = calculatePriceRisk(daily(levels));
    expect(risk?.largestFall).toEqual({ fraction: new Decimal("0.25"), from: on(98), to: on(99) });
  });

  it("puts how much it moves in yearly terms", () => {
    // Every day ×1.01 or ×0.99: the sample deviation of n alternating ±0.01 is 0.01 × √(n / (n − 1)).
    let level = new Decimal(100);
    const levels = ["100"];
    for (let index = 0; index < 100; index++) {
      level = level.times(index % 2 === 0 ? "1.01" : "0.99");
      levels.push(level.toString());
    }
    const expected = new Decimal("0.01")
      .times(new Decimal(100).dividedBy(99).sqrt())
      .times(new Decimal(365).sqrt());
    expect(calculatePriceRisk(daily(levels))?.volatility.toDecimalPlaces(10)).toEqual(
      expected.toDecimalPlaces(10),
    );
  });

  it("a price that never moves has no risk", () => {
    const risk = calculatePriceRisk(daily(Array.from({ length: 100 }, () => "5")));
    expect(risk).toMatchObject({
      volatility: new Decimal(0),
      largestFall: undefined,
      yearlyReturn: undefined,
    });
  });

  it("needs three months of prices without long gaps", () => {
    const flat = (length: number) => Array.from({ length }, () => "5");
    expect(calculatePriceRisk(daily(flat(80)))).toBeUndefined();
    expect(calculatePriceRisk(daily(flat(40), 7))).toBeUndefined();
    expect(calculatePriceRisk(daily(flat(100), 30))).toBeUndefined();
    // After a gap, only what follows counts.
    const afterGap = daily(flat(100)).map((point) => ({ ...point, date: addDays(point.date, 60) }));
    expect(calculatePriceRisk([{ date: start, level: new Decimal(9) }, ...afterGap])).toMatchObject({
      from: on(60),
      largestFall: undefined,
    });
  });

  it("gives a yearly return only after a year", () => {
    const levels = Array.from({ length: 366 }, (_, index) => (index === 365 ? "110" : "100"));
    expect(calculatePriceRisk(daily(levels))?.yearlyReturn?.toDecimalPlaces(10).toString()).toBe("0.1");
  });
});
