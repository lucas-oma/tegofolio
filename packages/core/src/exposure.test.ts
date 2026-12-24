// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { calculateExposure, type ExposureHolding } from "./exposure";
import { createExchangeRate } from "./fx";
import { createMoney } from "./money";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}
const BRL = currency("BRL");
const USD = currency("USD");
const brl = (amount: string) => createMoney(amount, BRL);

function holding(institutionKey: string | undefined, amount: string, extra: Partial<ExposureHolding> = {}) {
  return { institutionKey, value: brl(amount), isDebt: false, isSubordinated: false, ...extra };
}

describe("calculateExposure", () => {
  it("measures each institution and subordinated debt against net worth", () => {
    const exposure = calculateExposure({
      baseCurrency: BRL,
      holdings: [
        holding("a", "500"),
        holding("a", "100", { isSubordinated: true }),
        { ...holding("b", "0"), value: createMoney("60", USD) },
        holding(undefined, "300"),
        holding("a", "200", { isDebt: true }),
      ],
      uncovered: [brl("150"), createMoney("10", USD)],
      rates: [createExchangeRate(USD, BRL, "5")],
    });
    if (!exposure.ok) throw new Error(exposure.error.code);
    const { netWorth, institutions, subordinated, uncovered } = exposure.value;
    // 500 + 100 + 60 × 5 + 300 − 200
    expect(netWorth.amount.toString()).toBe("1000");
    expect(
      institutions.map(({ institutionKey, total, shareOfNetWorth }) => [
        institutionKey,
        total.amount.toString(),
        shareOfNetWorth?.toString(),
      ]),
    ).toEqual([
      ["a", "600", "0.6"],
      ["b", "300", "0.3"],
    ]);
    expect(institutions[0]?.subordinated.amount.toString()).toBe("100");
    expect(subordinated.shareOfNetWorth?.toString()).toBe("0.1");
    expect([uncovered.total.amount.toString(), uncovered.shareOfNetWorth?.toString()]).toEqual([
      "200",
      "0.2",
    ]);
  });

  it("gives no share when debts are as large as what's owned", () => {
    const exposure = calculateExposure({
      baseCurrency: BRL,
      holdings: [holding("a", "100"), holding("a", "100", { isDebt: true })],
      uncovered: [],
      rates: [],
    });
    expect(exposure.ok && exposure.value.institutions[0]?.shareOfNetWorth).toBeUndefined();
  });

  it("reports a missing rate instead of guessing", () => {
    const exposure = calculateExposure({
      baseCurrency: BRL,
      holdings: [{ ...holding("a", "0"), value: createMoney("1", USD) }],
      uncovered: [],
      rates: [],
    });
    expect(exposure).toMatchObject({ ok: false, error: { code: "missing_fx_rate" } });
  });
});
