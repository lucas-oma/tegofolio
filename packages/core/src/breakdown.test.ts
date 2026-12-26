// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { calculateBreakdown } from "./breakdown";
import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createExchangeRate } from "./fx";
import { createMoney } from "./money";

const c = (code: string) => {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
};
const [PYG, USD] = [c("PYG"), c("USD")];
const rates = [createExchangeRate(USD, PYG, "7000")];

describe("calculateBreakdown", () => {
  it("groups what's owned by key, largest first, and keeps debts apart", () => {
    const result = calculateBreakdown({
      baseCurrency: PYG,
      rates,
      items: [
        { key: "cash", value: createMoney("1000000", PYG), isDebt: false },
        { key: "stock", value: createMoney("1000", USD), isDebt: false },
        { key: "cash", value: createMoney("2000000", PYG), isDebt: false },
        { key: "debt", value: createMoney("4000000", PYG), isDebt: true },
      ],
    });
    if (!result.ok) throw new Error(result.error.code);
    const { owned, debts, netWorth, parts } = result.value;
    expect([owned, debts, netWorth].map(({ amount }) => amount.toString())).toEqual([
      "10000000",
      "4000000",
      "6000000",
    ]);
    expect(parts.map(({ key, total, share }) => [key, total.amount.toString(), share?.toString()])).toEqual([
      ["stock", "7000000", "0.7"],
      ["cash", "3000000", "0.3"],
    ]);
  });

  it("leaves out empty parts, and has no shares when nothing is owned", () => {
    const result = calculateBreakdown({
      baseCurrency: PYG,
      rates,
      items: [{ key: "cash", value: createMoney("0", PYG), isDebt: false }],
    });
    expect(result.ok && result.value.parts).toEqual([]);
  });

  it("says which rates are missing, debts included", () => {
    const result = calculateBreakdown({
      baseCurrency: PYG,
      rates: [],
      items: [{ key: "debt", value: createMoney("1", USD), isDebt: true }],
    });
    expect(!result.ok && result.error.details?.["currencies"]).toEqual(["USD"]);
  });

  it("parts add up to what's owned, and what's owned minus debts is net worth", () => {
    const item = fc.record({
      key: fc.constantFrom("a", "b", "c"),
      amount: fc.integer({ min: 0, max: 1_000_000_000 }),
      currency: fc.constantFrom(PYG, USD),
      isDebt: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(item, { maxLength: 30 }), (drawn) => {
        const items = drawn.map(({ key, amount, currency, isDebt }) => ({
          key,
          isDebt,
          value: createMoney(String(amount), currency),
        }));
        const result = calculateBreakdown({ baseCurrency: PYG, rates, items });
        if (!result.ok) throw new Error(result.error.code);
        const { owned, debts, netWorth, parts } = result.value;
        const sum = Decimal.sum(0, ...parts.map(({ total }) => total.amount));
        expect(sum.equals(owned.amount)).toBe(true);
        expect(owned.amount.minus(debts.amount).equals(netWorth.amount)).toBe(true);
      }),
    );
  });
});
