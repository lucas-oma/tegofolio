// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createExchangeRate } from "./fx";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import {
  calculateGain,
  combineMoneyHistories,
  compareWithIndex,
  convertMoneyHistory,
  createUnitMoneyHistory,
  takeMoneyHistoryPart,
  type MoneyHistory,
} from "./money-history";

const code = (value: string) => {
  const parsed = parseCurrencyCode(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const USD = code("USD");
const PYG = code("PYG");
const day = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const asOf = day("2026-12-26");
const history = (value: string, ...flows: (readonly [string, string])[]): MoneyHistory => ({
  currency: USD,
  asOf,
  flows: flows.map(([date, amount]) => ({ date: day(date), amount: new Decimal(amount) })),
  value: new Decimal(value),
});

describe("calculateGain", () => {
  it("is what came back plus what's left, minus what was put in", () => {
    const deposit = history("1000", ["2025-12-26", "-1000"], ["2026-06-26", "40"], ["2026-12-26", "40"]);
    expect(calculateGain(deposit).toString()).toBe("80");
    expect(calculateGain(takeMoneyHistoryPart(deposit, new Decimal("0.5"))).toString()).toBe("40");
  });
});

describe("compareWithIndex", () => {
  /** 100 until the end of 2025, 110 from 2026 on. */
  const indexOn = (date: IsoDate) => new Decimal(date < "2026-01-01" ? "100" : "110");

  it("moves the same money on the same dates into the index", () => {
    // 1000 at 100 are 10 units; taking 220 out at 110 sells 2; the 8 left are worth 880.
    const result = compareWithIndex(history("900", ["2025-12-26", "-1000"], ["2026-06-26", "220"]), indexOn);
    expect(result?.indexValue.toString()).toBe("880");
    expect(result?.difference.toString()).toBe("20");
  });

  it("gives both as a yearly rate", () => {
    const result = compareWithIndex(history("1080", ["2025-12-26", "-1000"]), indexOn);
    expect(result?.xirr?.toDecimalPlaces(8).toString()).toBe("0.08");
    expect(result?.indexXirr?.toDecimalPlaces(8).toString()).toBe("0.1");
    expect(result?.difference.toString()).toBe("-20");
  });

  it("doesn't guess when the index isn't known on a date", () => {
    const known = (date: IsoDate) => (date < "2026-01-01" ? undefined : new Decimal(1));
    expect(compareWithIndex(history("1080", ["2025-12-26", "-1000"]), known)).toBeUndefined();
    expect(compareWithIndex(history("1"), () => new Decimal(0))).toBeUndefined();
  });

  it("an index that never moves gives back what was put in, so the difference is the gain", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 1_000_000 }), { minLength: 1, maxLength: 6 }),
        (amounts) => {
          const total = amounts.reduce((sum, amount) => sum + amount, 0);
          const flat = history(
            String(total + 7),
            ...amounts.map(
              (amount, index) => [`2026-0${String(index + 1)}-01`, `-${String(amount)}`] as const,
            ),
          );
          const result = compareWithIndex(flat, () => new Decimal(3));
          return result?.difference.minus(calculateGain(flat)).abs().lessThan("1e-20") === true;
        },
      ),
    );
  });
});

describe("combineMoneyHistories", () => {
  it("adds up the gains, and refuses to mix currencies", () => {
    const a = history("110", ["2026-01-01", "-100"]);
    const combined = combineMoneyHistories([a, a], { currency: USD, asOf });
    expect(calculateGain(combined).toString()).toBe("20");
    expect(() => combineMoneyHistories([a], { currency: PYG, asOf })).toThrow();
  });
});

describe("convertMoneyHistory", () => {
  const deposit = history("100", ["2025-12-26", "-100"]);

  it("converts each amount at its own day's rate, so the exchange rate is part of the gain", () => {
    const converted = convertMoneyHistory(deposit, PYG, (_currency, date) =>
      createExchangeRate(USD, PYG, date === asOf ? "7000" : "7500"),
    );
    expect(converted.ok && calculateGain(converted.value).toString()).toBe("-50000");
  });

  it("says when a rate is missing", () => {
    const converted = convertMoneyHistory(deposit, PYG, () => undefined);
    expect(!converted.ok && converted.error.code).toBe("missing_fx_rate");
  });
});

describe("createUnitMoneyHistory", () => {
  const usd = (amount: string) => createMoney(amount, USD);
  const input = {
    currency: USD,
    opening: { date: day("2025-01-10"), quantity: new Decimal(10), cost: usd("1000") },
    entries: [
      { type: "sell", date: day("2026-06-01"), quantity: new Decimal(4), amount: usd("600"), fee: usd("10") },
    ],
    income: [{ type: "dividend", date: day("2025-06-01"), amount: usd("30") }],
    prices: [
      { date: day("2025-12-20"), price: usd("120"), isManual: false },
      { date: day("2026-12-24"), price: usd("150"), isManual: false },
    ],
    asOf,
  } as const;

  it("from the start, gains are the same as the product's own total", () => {
    const result = createUnitMoneyHistory(input);
    // 6 × 150 + 590 + 30 − 1000
    expect(result.ok && result.value && calculateGain(result.value).toString()).toBe("520");
  });

  it("from a later day, it starts with what it was worth then", () => {
    const result = createUnitMoneyHistory({ ...input, from: day("2025-12-26") });
    // 6 × 150 + 590 − 10 × 120
    expect(result.ok && result.value && calculateGain(result.value).toString()).toBe("290");
  });

  it("isn't known without the cost, or without a price for the first day", () => {
    const withoutCost = { ...input, opening: { ...input.opening, cost: undefined } };
    expect(createUnitMoneyHistory(withoutCost)).toEqual({ ok: true, value: undefined });
    expect(createUnitMoneyHistory({ ...input, from: day("2025-12-01") })).toEqual({
      ok: true,
      value: undefined,
    });
  });
});
