// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney, type Money } from "./money";
import { calculateUnitHolding, findPriceOn, type UnitEntry } from "./unit-holding";

const parsedUsd = parseCurrencyCode("USD");
if (!parsedUsd.ok) throw new Error("USD");
const currency = parsedUsd.value;
const usd = (amount: string): Money => createMoney(amount, currency);
const day = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const trade =
  (type: "buy" | "sell") =>
  (date: string, quantity: string, amount: string, fee?: string): UnitEntry => ({
    type,
    date: day(date),
    quantity: new Decimal(quantity),
    amount: usd(amount),
    fee: fee === undefined ? undefined : usd(fee),
  });
const buy = trade("buy");
const sell = trade("sell");
const split = (date: string, ratio: string): UnitEntry => ({
  type: "split",
  date: day(date),
  ratio: new Decimal(ratio),
});
const asOf = day("2026-12-26");

const hold = (
  entries: readonly UnitEntry[],
  options: { asOf?: IsoDate; opening?: [string, string?] } = {},
) => {
  const [quantity, cost] = options.opening ?? [];
  const result = calculateUnitHolding({
    currency,
    entries,
    asOf: options.asOf ?? asOf,
    opening:
      quantity === undefined
        ? undefined
        : { quantity: new Decimal(quantity), cost: cost === undefined ? undefined : usd(cost) },
  });
  if (!result.ok) return result.error;
  const { quantity: units, cost: total, averageCost, realizedGain } = result.value;
  return {
    units: units.toString(),
    cost: total?.amount.toString(),
    average: averageCost?.amount.toString(),
    gain: realizedGain?.amount.toString(),
  };
};

describe("calculateUnitHolding", () => {
  const twoBuys = [buy("2026-01-10", "10", "1000"), buy("2026-02-10", "10", "1200")];

  it("uses the average cost of everything bought", () => {
    expect(hold([...twoBuys, sell("2026-03-10", "5", "650")])).toEqual({
      units: "15",
      cost: "1650",
      average: "110",
      gain: "100",
    });
  });

  it("adds fees to what was paid and takes them from what was received", () => {
    expect(hold([buy("2026-01-10", "10", "1000", "10"), sell("2026-02-10", "10", "1100", "5")])).toEqual({
      units: "0",
      cost: "0",
      average: undefined,
      gain: "85",
    });
  });

  it("a split changes the units and the average cost, not the total cost", () => {
    expect(hold([...twoBuys, split("2026-03-01", "2")])).toEqual({
      units: "40",
      cost: "2200",
      average: "55",
      gain: "0",
    });
    expect(hold([...twoBuys, split("2026-03-01", "0.1")])).toMatchObject({ units: "2", average: "1100" });
  });

  it("refuses to sell more than what was held that day", () => {
    const early = [buy("2026-02-10", "10", "1000"), sell("2026-01-10", "1", "100")];
    expect(hold(early)).toMatchObject({ code: "units_not_held", details: { date: "2026-01-10", held: "0" } });
    expect(hold([...twoBuys, sell("2026-03-10", "20.0000000001", "1")])).toMatchObject({
      code: "units_not_held",
      details: { held: "20" },
    });
  });

  it("orders by date, and on the same day splits first, then purchases, then sales", () => {
    const sameDay = [sell("2026-01-10", "20", "1100"), buy("2026-01-10", "10", "500")];
    expect(hold([...sameDay, split("2026-01-10", "2")], { opening: ["5", "500"] })).toMatchObject({
      units: "0",
      gain: "100",
    });
  });

  it("ignores what happened after the date asked for", () => {
    expect(hold([...twoBuys, sell("2026-03-10", "5", "650")], { asOf: day("2026-01-31") })).toMatchObject({
      units: "10",
      cost: "1000",
    });
  });

  it("doesn't invent a gain when the cost isn't known, until those units are gone", () => {
    expect(hold([buy("2026-01-10", "5", "500")], { opening: ["10"] })).toEqual({
      units: "15",
      cost: undefined,
      average: undefined,
      gain: "0",
    });
    const soldAndBoughtAgain = [sell("2026-01-10", "10", "900"), buy("2026-02-10", "4", "400")];
    expect(hold(soldAndBoughtAgain, { opening: ["10"] })).toEqual({
      units: "4",
      cost: "400",
      average: "100",
      gain: undefined,
    });
  });

  it("starts from the units already held and what they cost", () => {
    expect(hold([sell("2026-01-10", "4", "600")], { opening: ["10", "1000"] })).toEqual({
      units: "6",
      cost: "600",
      average: "100",
      gain: "200",
    });
  });

  it("never holds less than zero units, and no money appears or disappears", () => {
    const entry = fc.record({
      type: fc.constantFrom("buy" as const, "sell" as const, "split" as const),
      dayOfMonth: fc.integer({ min: 1, max: 28 }),
      quantity: fc.integer({ min: 1, max: 1000 }),
      amount: fc.integer({ min: 0, max: 1_000_000 }),
      fee: fc.integer({ min: 0, max: 100 }),
    });
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 12 }), (rows) => {
        const entries = rows.map(({ type, dayOfMonth, quantity, amount, fee }) => {
          const date = `2026-01-${String(dayOfMonth).padStart(2, "0")}`;
          if (type === "split") return split(date, String(quantity / 100));
          return (type === "buy" ? buy : sell)(date, String(quantity), String(amount), String(fee));
        });
        const result = calculateUnitHolding({ currency, entries, asOf, opening: undefined });
        if (!result.ok) return true; // a sale of more than what was held
        const { quantity, cost, realizedGain } = result.value;
        const total = (type: string, sign: 1 | -1) =>
          rows
            .filter((row) => row.type === type)
            .reduce((sum, { amount, fee }) => sum + amount + sign * fee, 0);
        // What was paid for everything = what's left at cost + the cost of what was sold.
        const costOfSold = new Decimal(String(total("sell", -1))).minus(realizedGain?.amount ?? "0");
        const difference = costOfSold.plus(cost?.amount ?? "0").minus(String(total("buy", 1)));
        return !quantity.isNegative() && difference.abs().lessThan("1e-20");
      }),
    );
  });
});

describe("findPriceOn", () => {
  const price = (date: string, amount: string, isManual = false) => ({
    date: day(date),
    price: usd(amount),
    isManual,
  });
  const prices = [price("2026-01-10", "10"), price("2026-01-20", "12"), price("2026-01-20", "11", true)];

  it("takes the last price on or before the date; one typed by the person wins on the same day", () => {
    expect(findPriceOn(prices, day("2026-01-19"))).toBe(prices[0]);
    expect(findPriceOn(prices, day("2026-01-20"))).toBe(prices[2]);
    expect(findPriceOn(prices, asOf)).toBe(prices[2]);
  });

  it("doesn't guess a price before the first one", () => {
    expect(findPriceOn(prices, day("2026-01-09"))).toBeUndefined();
  });
});
