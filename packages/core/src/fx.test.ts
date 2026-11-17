// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { convertMoney, type ExchangeRate } from "./fx";
import { createMoney, roundMoney } from "./money";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

const USD = currency("USD");
const PYG = currency("PYG");
const EUR = currency("EUR");

const usdPyg: ExchangeRate = { base: USD, quote: PYG, rate: new Decimal("6060.86") };

describe("convertMoney", () => {
  it("converts with a direct rate (1 base = rate quote)", () => {
    const converted = convertMoney(createMoney("50000", USD), { to: PYG, rate: usdPyg });
    expect(converted).toEqual({ ok: true, value: createMoney("303043000", PYG) });
  });

  it("converts with the inverse of a rate for the opposite pair", () => {
    const converted = convertMoney(createMoney("303043000", PYG), { to: USD, rate: usdPyg });
    if (!converted.ok) throw new Error("expected ok");
    expect(converted.value.amount.equals(new Decimal("50000"))).toBe(true);
  });

  it("returns the same amount when the currency already matches", () => {
    expect(convertMoney(createMoney("10", PYG), { to: PYG, rate: usdPyg })).toEqual({
      ok: true,
      value: createMoney("10", PYG),
    });
  });

  it("rejects a rate that doesn't connect the two currencies", () => {
    expect(convertMoney(createMoney("10", EUR), { to: PYG, rate: usdPyg })).toEqual({
      ok: false,
      error: {
        code: "fx_rate_mismatch",
        details: { from: "EUR", to: "PYG", rateBase: "USD", rateQuote: "PYG" },
      },
    });
  });

  it("A→B→A returns the original amount after rounding (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000_000 }),
        fc.integer({ min: 1, max: 99_999_999 }),
        (cents, rateHundredths) => {
          const original = createMoney(new Decimal(cents).dividedBy(100), USD);
          const rate: ExchangeRate = {
            base: USD,
            quote: PYG,
            rate: new Decimal(rateHundredths).dividedBy(100),
          };
          const there = convertMoney(original, { to: PYG, rate });
          if (!there.ok) throw new Error("expected ok");
          const back = convertMoney(there.value, { to: USD, rate });
          if (!back.ok) throw new Error("expected ok");
          expect(roundMoney(back.value).amount.equals(original.amount)).toBe(true);
        },
      ),
    );
  });
});
