// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, parseCurrencyCode, parseIsoDate, type IsoDate } from "@tego/core";
import { describe, expect, it } from "vitest";

import { type CalendarPayment } from "./calendar-repository";
import { groupIncomeCalendar, groupMaturityLadder, listMonthsBetween } from "./group-calendar";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

function currency(code: "PYG" | "USD") {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

function payment(
  id: string,
  dueDate: string,
  amount: string,
  options: {
    kind?: CalendarPayment["kind"];
    status?: CalendarPayment["status"];
    currency?: "PYG" | "USD";
  } = {},
): CalendarPayment {
  return {
    id,
    positionId: "p",
    accountId: "account",
    depositName: "CDA",
    kind: options.kind ?? "coupon",
    dueDate: d(dueDate),
    unadjustedDate: d(dueDate),
    amount: createMoney(amount, currency(options.currency ?? "PYG")),
    status: options.status ?? "expected",
  };
}

describe("income calendar", () => {
  const payments = [
    payment("old-paid", "2026-10-15", "1", { status: "paid" }),
    payment("old-late", "2026-11-02", "2", { status: "late" }),
    payment("nov", "2026-11-20", "100"),
    payment("dec-pyg", "2026-12-15", "200"),
    payment("dec-usd", "2026-12-15", "50", { currency: "USD" }),
    payment("dec-principal", "2026-12-15", "10000", { kind: "principal" }),
    payment("far", "2027-11-15", "300"),
  ];

  it("lists overdue payments apart, then the next 12 months with totals per currency and kind", () => {
    const calendar = groupIncomeCalendar(payments, d("2026-11-17"));
    expect(calendar.overdue.map(({ id }) => id)).toEqual(["old-late"]);
    expect(calendar.months.map(({ month }) => month)).toEqual(["2026-11", "2026-12"]);
    const december = calendar.months[1];
    expect(december?.interestByCurrency.map((money) => [money.currency, money.amount.toFixed()])).toEqual([
      ["PYG", "200"],
      ["USD", "50"],
    ]);
    expect(december?.principalByCurrency.map((money) => money.amount.toFixed())).toEqual(["10000"]);
  });
});

describe("maturity ladder", () => {
  it("adds up principal still to be repaid by month, from this month on", () => {
    const ladder = groupMaturityLadder(
      [
        payment("past", "2026-10-15", "1", { kind: "principal" }),
        payment("paid", "2026-12-01", "5", { kind: "principal", status: "paid" }),
        payment("a", "2026-12-15", "100", { kind: "principal" }),
        payment("b", "2026-12-20", "50", { kind: "principal" }),
        payment("c", "2027-03-01", "70", { kind: "principal", currency: "USD" }),
        payment("coupon", "2027-03-01", "9"),
      ],
      d("2026-11-17"),
    );
    expect(
      ladder.map(({ month, principalByCurrency }) => [
        month,
        principalByCurrency.map((money) => money.amount.toFixed()),
      ]),
    ).toEqual([
      ["2026-12", ["150"]],
      ["2027-03", ["70"]],
    ]);
  });
});

describe("listMonthsBetween", () => {
  it("includes empty months and crosses years", () => {
    expect(listMonthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(listMonthsBetween("2027-03", "2027-03")).toEqual(["2027-03"]);
    expect(listMonthsBetween("2027-03", "2027-01")).toEqual([]);
  });
});
