// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { allocateMoney, roundMoneyParts } from "./allocate-money";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createMoney, sumMoney } from "./money";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

const USD = currency("USD");
const PYG = currency("PYG");
const weights = (...values: string[]): Decimal[] => values.map((value) => new Decimal(value));
const texts = (parts: readonly { amount: Decimal }[]): string[] =>
  parts.map(({ amount }) => amount.toString());

describe("allocateMoney", () => {
  it("gives the units left over to the largest remainders, then to the earlier part", () => {
    expect(texts(allocateMoney(createMoney("100", USD), weights("1", "1", "1")))).toEqual([
      "33.34",
      "33.33",
      "33.33",
    ]);
    // 10 × 1/6 = 1.67, 10 × 2/6 = 3.33, 10 × 3/6 = 5
    expect(texts(allocateMoney(createMoney("10", PYG), weights("1", "2", "3")))).toEqual(["2", "3", "5"]);
  });

  it("returns zeros when there's nothing to weigh by", () => {
    expect(texts(allocateMoney(createMoney("10", PYG), weights("0", "0")))).toEqual(["0", "0"]);
    expect(allocateMoney(createMoney("10", PYG), [])).toEqual([]);
  });

  it("always adds up exactly", () => {
    fc.assert(
      fc.property(
        fc.nat(10_000_000),
        fc.array(fc.nat(1000), { minLength: 1, maxLength: 8 }).filter((values) => values.some((v) => v > 0)),
        (cents, values) => {
          const total = createMoney(new Decimal(cents).dividedBy(100), USD);
          const parts = allocateMoney(
            total,
            values.map((value) => new Decimal(value)),
          );
          expect(sumMoney(parts, USD)).toEqual(total);
        },
      ),
    );
  });
});

describe("roundMoneyParts", () => {
  it("keeps the rounded whole, not the sum of rounded parts", () => {
    expect(texts(roundMoneyParts(weights("0.4", "0.4", "0.4"), PYG))).toEqual(["1", "0", "0"]);
    expect(texts(roundMoneyParts(weights("228300000", "0.4"), PYG))).toEqual(["228300000", "0"]);
  });
});
