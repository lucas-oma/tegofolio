// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney, type Money } from "./money";
import { calculateUnitReturns } from "./unit-returns";

const parsedUsd = parseCurrencyCode("USD");
if (!parsedUsd.ok) throw new Error("USD");
const currency = parsedUsd.value;
const usd = (amount: string): Money => createMoney(amount, currency);
const day = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const units = (value: string) => new Decimal(value);
const start = day("2025-12-26");
const asOf = day("2026-12-26");

const evaluate = (options: Partial<Parameters<typeof calculateUnitReturns>[0]>) => {
  const result = calculateUnitReturns({
    currency,
    opening: { date: start, quantity: units("10"), cost: usd("1000") },
    entries: [],
    income: [],
    price: usd("110"),
    asOf,
    ...options,
  });
  if (!result.ok) throw new Error(result.error.code);
  const { value, unrealizedGain, income, totalGain, xirr } = result.value;
  return {
    value: value?.amount.toString(),
    unrealized: unrealizedGain?.amount.toString(),
    income: income.amount.toString(),
    total: totalGain?.amount.toString(),
    xirr: xirr?.toDecimalPlaces(6).toString(),
  };
};

describe("calculateUnitReturns", () => {
  it("values the units at the price, and annualizes what was earned", () => {
    expect(evaluate({})).toEqual({
      value: "1100",
      unrealized: "100",
      income: "0",
      total: "100",
      xirr: "0.1",
    });
  });

  it("adds sales and dividends to the gain, and takes away fees", () => {
    const result = evaluate({
      entries: [{ type: "sell", date: asOf, quantity: units("5"), amount: usd("600"), fee: usd("10") }],
      income: [
        { type: "dividend", date: asOf, amount: usd("30") },
        { type: "fee", date: asOf, amount: usd("5") },
      ],
    });
    // Units left: 550 − 500. Sale: 590 − 500. Income: 30 − 5.
    expect(result).toEqual({ value: "550", unrealized: "50", income: "25", total: "165", xirr: "0.165" });
  });

  it("without a price, there's no value and no gain", () => {
    expect(evaluate({ price: undefined })).toEqual({
      value: undefined,
      unrealized: undefined,
      income: "0",
      total: undefined,
      xirr: undefined,
    });
  });

  it("without the cost, there's a value but no gain", () => {
    const opening = { date: start, quantity: units("10"), cost: undefined };
    expect(evaluate({ opening })).toEqual({
      value: "1100",
      unrealized: undefined,
      income: "0",
      total: undefined,
      xirr: undefined,
    });
  });

  it("once everything is sold it needs no price", () => {
    const entries = [{ type: "sell" as const, date: asOf, quantity: units("10"), amount: usd("1200") }];
    expect(evaluate({ entries, price: undefined })).toEqual({
      value: "0",
      unrealized: "0",
      income: "0",
      total: "200",
      xirr: "0.2",
    });
  });

  it("doesn't annualize something bought today, or whose start isn't known", () => {
    expect(evaluate({ asOf: start }).xirr).toBeUndefined();
    const opening = { date: undefined, quantity: units("10"), cost: usd("1000") };
    expect(evaluate({ opening })).toMatchObject({ total: "100", xirr: undefined });
  });

  it("refuses a history that sells more than what was held", () => {
    const entries = [{ type: "sell" as const, date: asOf, quantity: units("11"), amount: usd("1") }];
    const opening = { date: start, quantity: units("10"), cost: undefined };
    const result = calculateUnitReturns({ currency, opening, entries, income: [], price: undefined, asOf });
    expect(!result.ok && result.error.code).toBe("units_not_held");
  });
});
