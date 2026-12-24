// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createMoney } from "./money";
import { calculateNetWorth } from "./net-worth";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

const USD = currency("USD");
const PYG = currency("PYG");
const BRL = currency("BRL");
const usdPyg = { base: USD, quote: PYG, rate: new Decimal("6060.86") };

describe("calculateNetWorth", () => {
  it("adds principal and accrued interest per currency, then converts to the base currency", () => {
    const result = calculateNetWorth({
      baseCurrency: PYG,
      balances: [
        { principal: createMoney("300000000", PYG), accruedInterest: createMoney("8000000", PYG) },
        { principal: createMoney("150000000", PYG) },
        { principal: createMoney("50000", USD), accruedInterest: createMoney("125.50", USD) },
      ],
      rates: [usdPyg],
    });
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value.byCurrency).toEqual([createMoney("458000000", PYG), createMoney("50125.50", USD)]);
    // 458,000,000 + 50,125.50 × 6,060.86
    expect(result.value.total).toEqual(createMoney("761803637.93", PYG));
    expect(result.value.ratesUsed).toEqual([usdPyg]);
  });

  it("subtracts debts, and counts only the household's part of a shared account", () => {
    const result = calculateNetWorth({
      baseCurrency: PYG,
      balances: [
        { principal: createMoney("400000000", PYG), householdFraction: new Decimal("0.5") },
        { principal: createMoney("50000000", PYG), isDebt: true },
        {
          principal: createMoney("1000", USD),
          accruedInterest: createMoney("20", USD),
          householdFraction: new Decimal("0.5"),
          isDebt: true,
        },
      ],
      rates: [{ ...usdPyg, rate: new Decimal("6000") }],
    });
    if (!result.ok) throw new Error(result.error.code);
    // 400M × ½ − 50M; −(1,000 + 20) × ½ = −510 USD
    expect(result.value.byCurrency).toEqual([createMoney("150000000", PYG), createMoney("-510", USD)]);
    expect(result.value.total).toEqual(createMoney("146940000", PYG));
  });

  it("is zero in the base currency when there are no balances", () => {
    const result = calculateNetWorth({ baseCurrency: PYG, balances: [], rates: [] });
    expect(result).toEqual({
      ok: true,
      value: { total: createMoney("0", PYG), byCurrency: [], ratesUsed: [] },
    });
  });

  it("reports every currency without a rate instead of guessing", () => {
    const result = calculateNetWorth({
      baseCurrency: PYG,
      balances: [{ principal: createMoney("1", USD) }, { principal: createMoney("1", BRL) }],
      rates: [],
    });
    expect(result).toEqual({
      ok: false,
      error: { code: "missing_fx_rate", details: { currencies: ["BRL", "USD"], baseCurrency: "PYG" } },
    });
  });
});
