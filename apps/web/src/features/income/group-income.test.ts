// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, parseCurrencyCode, parseIsoDate } from "@tego/core";
import { describe, expect, it } from "vitest";

import { groupIncome } from "./group-income";

const d = (value: string) => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const money = (amount: string, code = "PYG") => {
  const currency = parseCurrencyCode(code);
  if (!currency.ok) throw new Error(code);
  return createMoney(amount, currency.value);
};
const asOf = d("2026-12-26");

describe("groupIncome", () => {
  it("groups what was received and what's expected by month and year, per currency", () => {
    const [pyg, usd] = groupIncome({
      asOf,
      received: [
        { type: "interest", date: d("2025-03-01"), amount: money("100") },
        { type: "interest", date: d("2026-01-31"), amount: money("200") },
        { type: "interest", date: d("2026-12-01"), amount: money("300") },
        { type: "dividend", date: d("2026-12-02"), amount: money("40") },
        { type: "dividend", date: d("2026-05-02"), amount: money("5", "USD") },
      ],
      expected: [
        { date: d("2026-12-26"), amount: money("1") },
        { date: d("2027-11-30"), amount: money("2") },
        // Overdue, and beyond the last month shown.
        { date: d("2026-12-25"), amount: money("1000") },
        { date: d("2027-12-01"), amount: money("1000") },
      ],
    });
    if (pyg === undefined || usd === undefined) throw new Error("currencies");
    expect(pyg.months.length).toBe(23);
    expect([pyg.months[0]?.month, pyg.months.at(-1)?.month]).toEqual(["2026-01", "2027-11"]);
    const december = pyg.months.find(({ month }) => month === "2026-12");
    expect([december?.received, december?.expected]).toEqual([money("340"), money("1")]);
    expect([pyg.recent, pyg.upcoming]).toEqual([money("540"), money("3")]);
    expect(pyg.years).toEqual([
      { year: "2026", interest: money("500"), dividends: money("40"), total: money("540") },
      { year: "2025", interest: money("100"), dividends: money("0"), total: money("100") },
    ]);
    expect(usd.years.map(({ year, total }) => [year, total])).toEqual([["2026", money("5", "USD")]]);
  });

  it("is empty without income", () => {
    expect(groupIncome({ asOf, received: [], expected: [] })).toEqual([]);
  });
});
