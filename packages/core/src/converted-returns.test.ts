// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { NO_HOLIDAYS_CALENDAR } from "./business-day-calendar";
import {
  calculateConvertedFixedIncomeReturns,
  calculateConvertedUnitReturns,
  type RateFinder,
} from "./converted-returns";
import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type FixedRateTerms } from "./fixed-income";
import { calculateFixedIncomeReturns, createFixedIncomeValuation } from "./fixed-income-returns";
import { createExchangeRate } from "./fx";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { createRate } from "./rate";
import { type calculateUnitReturns } from "./unit-returns";

const c = (code: string) => {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
};
const d = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const [PYG, USD] = [c("PYG"), c("USD")];
const usd = (amount: string) => createMoney(amount, USD);
const start = d("2026-01-01");
const end = d("2027-01-01");

const ratesByDate =
  (rates: Record<string, string>): RateFinder =>
  (currency, date) => {
    const rate = rates[date];
    return rate === undefined ? undefined : createExchangeRate(currency, PYG, rate);
  };

/** 100 dollars at 10% for a year, paid at the end. */
function deposit(currency = USD, amount = "100") {
  const terms: FixedRateTerms = {
    principal: createMoney(amount, currency),
    startDate: start,
    maturityDate: end,
    rate: createRate("0.1"),
    couponFrequency: "at_maturity",
    dayCount: "act_365_fixed",
    compounding: "simple",
    businessDayConvention: "none",
    earlyRedemption: { type: "not_allowed" },
  };
  return createFixedIncomeValuation({
    terms,
    calendar: NO_HOLIDAYS_CALENDAR,
    expected: [
      {
        id: "i",
        unadjustedDate: end,
        amount: createMoney(terms.principal.amount.times("0.1"), currency),
        kind: "coupon",
      },
      { id: "p", unadjustedDate: end, amount: terms.principal, kind: "principal" },
    ],
    receipts: [],
  });
}

const isClose = (actual: Decimal, expected: string) => actual.minus(expected).abs().lessThan("1e-10");

describe("returns seen from another currency", () => {
  it("a dollar deposit that earns 10% loses 1% in guaraníes if the dollar falls 10%", () => {
    const result = calculateConvertedFixedIncomeReturns({
      valuations: [deposit()],
      currency: PYG,
      asOf: end,
      rateOn: ratesByDate({ [start]: "7000", [end]: "6300" }),
    });
    if (!result.ok || !result.value.xirr.ok || !result.value.twr.ok) throw new Error("returns");
    expect(result.value.value.amount.toString()).toBe("693000");
    expect(isClose(result.value.xirr.value, "-0.01")).toBe(true);
    expect(isClose(result.value.twr.value.cumulative, "-0.01")).toBe(true);
  });

  it("adds up deposits in several currencies", () => {
    // 700,000 and 700,000 became 693,000 and 770,000.
    const result = calculateConvertedFixedIncomeReturns({
      valuations: [deposit(), deposit(PYG, "700000")],
      currency: PYG,
      asOf: end,
      rateOn: ratesByDate({ [start]: "7000", [end]: "6300" }),
    });
    if (!result.ok || !result.value.xirr.ok) throw new Error("returns");
    expect(isClose(result.value.xirr.value, "0.045")).toBe(true);
  });

  it("says which rate is missing instead of guessing it", () => {
    const options = { valuations: [deposit()], currency: PYG, asOf: end };
    expect(calculateConvertedFixedIncomeReturns({ ...options, rateOn: ratesByDate({ [end]: "1" }) })).toEqual(
      {
        ok: false,
        error: { code: "missing_fx_rate", details: { currency: "USD", date: start } },
      },
    );
  });

  it("changes nothing while the exchange rate doesn't move", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100_000 }), (rate) => {
        const valuations = [deposit()];
        const own = calculateFixedIncomeReturns({ valuations, currency: USD, asOf: end });
        const converted = calculateConvertedFixedIncomeReturns({
          valuations,
          currency: PYG,
          asOf: end,
          rateOn: ratesByDate({ [start]: String(rate), [end]: String(rate) }),
        });
        if (!own.xirr.ok || !converted.ok || !converted.value.xirr.ok) throw new Error("returns");
        expect(isClose(converted.value.xirr.value, own.xirr.value.toFixed(20))).toBe(true);
      }),
    );
  });

  it("converts what shares cost, sold for and are worth on their own days", () => {
    const sale = d("2026-07-01");
    const units = {
      currency: USD,
      opening: { date: start, quantity: new Decimal(10), cost: usd("100") },
      entries: [{ type: "sell", date: sale, quantity: new Decimal(5), amount: usd("60"), fee: usd("1") }],
      income: [{ type: "dividend", date: sale, amount: usd("2") }],
      price: usd("12"),
      asOf: end,
    } as const satisfies Parameters<typeof calculateUnitReturns>[0];
    const result = calculateConvertedUnitReturns({
      ...units,
      to: PYG,
      rateOn: ratesByDate({ [start]: "7000", [sale]: "6500", [end]: "6000" }),
    });
    if (!result.ok) throw new Error(result.error.code);
    // Cost 700,000. Sold half for 59 × 6,500 = 383,500; the rest is worth 60 × 6,000 = 360,000.
    expect(result.value.holding.realizedGain?.amount.toString()).toBe("33500");
    expect(result.value.unrealizedGain?.amount.toString()).toBe("10000");
    expect(result.value.income.amount.toString()).toBe("13000");
    expect(result.value.totalGain?.amount.toString()).toBe("56500");
    const missing = calculateConvertedUnitReturns({ ...units, to: PYG, rateOn: () => undefined });
    expect(!missing.ok && missing.error.code).toBe("missing_fx_rate");
  });

  it("doesn't know the gain when the day they were bought isn't known", () => {
    const result = calculateConvertedUnitReturns({
      currency: USD,
      opening: { date: undefined, quantity: new Decimal(10), cost: usd("100") },
      entries: [],
      income: [],
      price: usd("12"),
      asOf: end,
      to: PYG,
      rateOn: ratesByDate({ [end]: "6000" }),
    });
    expect(result.ok && [result.value.value?.amount.toString(), result.value.totalGain]).toEqual([
      "720000",
      undefined,
    ]);
  });
});
