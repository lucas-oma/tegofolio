// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { createExchangeRate } from "./fx";
import { createMoney, sumMoney, type Money } from "./money";
import { payOffDebts, type PersonalDebt } from "./pay-off-debts";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}
const PYG = currency("PYG");
const USD = currency("USD");
const pyg = (amount: string): Money => createMoney(amount, PYG);
const usd = (amount: string): Money => createMoney(amount, USD);
const debt = (debtId: string, amount: Money, overdue = createMoney("0", amount.currency)): PersonalDebt => ({
  debtId,
  amount,
  overdue,
});

/** `[amount left, overdue left]` per debt, or the error code. */
function payOff(
  debts: readonly PersonalDebt[],
  netted: Money,
  rates = [createExchangeRate(USD, PYG, "7300")],
) {
  const result = payOffDebts({ debts, netted, rates });
  return result.ok
    ? result.value.map(({ amount, overdue }) => [amount.amount.toFixed(), overdue.amount.toFixed()])
    : result.error.code;
}

describe("payOffDebts (ADR-0028 §4)", () => {
  it("clears a debt netted in full, and leaves the rest of one netted in part", () => {
    expect(payOff([debt("a", pyg("50000000"))], pyg("50000000"))).toEqual([["0", "0"]]);
    expect(payOff([debt("a", pyg("50000000"))], pyg("20000000"))).toEqual([["30000000", "0"]]);
    expect(payOff([debt("a", pyg("50000000"))], pyg("0"))).toEqual([["50000000", "0"]]);
    expect(payOff([], pyg("0"))).toEqual([]);
  });

  it("pays what's overdue first, then every debt in proportion", () => {
    const debts = [debt("a", pyg("60000000"), pyg("10000000")), debt("b", pyg("30000000"), pyg("5000000"))];
    expect(payOff(debts, pyg("6000000"))).toEqual([
      ["56000000", "6000000"],
      ["28000000", "3000000"],
    ]);
    // 15M overdue, then 15M over the 50M and 25M that weren't due yet.
    expect(payOff(debts, pyg("30000000"))).toEqual([
      ["40000000", "0"],
      ["20000000", "0"],
    ]);
  });

  it("lowers a debt in another currency at the given rate", () => {
    // 7,300,000 / 7,300 = 1,000 dollars.
    expect(payOff([debt("a", usd("5000"))], pyg("7300000"))).toEqual([["4000", "0"]]);
    expect(payOff([debt("a", usd("5000"))], pyg("7300000"), [])).toBe("missing_fx_rate");
  });

  it("refuses to pay more than what's owed", () => {
    expect(payOff([debt("a", pyg("100"))], pyg("101"))).toBe("netted_exceeds_debts");
  });

  it("always takes exactly the netted amount off the debts", () => {
    const parts = fc
      .tuple(fc.integer({ min: 0, max: 1_000_000_000 }), fc.integer({ min: 0, max: 100 }))
      .map(([amount, percent]) => ({ amount, overdue: Math.floor((amount * percent) / 100) }));
    fc.assert(
      fc.property(fc.array(parts, { maxLength: 5 }), fc.integer({ min: 0, max: 100 }), (rows, percent) => {
        const debts = rows.map(({ amount, overdue }, index) =>
          debt(String(index), pyg(String(amount)), pyg(String(overdue))),
        );
        const owed = sumMoney(
          debts.map(({ amount }) => amount),
          PYG,
        );
        const netted = createMoney(owed.amount.times(percent).dividedBy(100).floor(), PYG);
        const result = payOffDebts({ debts, netted, rates: [] });
        if (!result.ok) throw new Error(result.error.code);
        const left = sumMoney(
          result.value.map(({ amount }) => amount),
          PYG,
        );
        expect(left.amount.plus(netted.amount).equals(owed.amount)).toBe(true);
        for (const { amount, overdue } of result.value) {
          expect(overdue.amount.isNegative()).toBe(false);
          expect(amount.amount.greaterThanOrEqualTo(overdue.amount)).toBe(true);
        }
      }),
    );
  });
});
