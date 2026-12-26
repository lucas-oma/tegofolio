// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createBusinessDayCalendar } from "./business-day-calendar";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import {
  canKeepRecordedPayments,
  classifyCashflowStatus,
  diffExpectedCashflows,
  planExpectedCashflows,
  type PlannedCashflow,
  type StoredCashflow,
} from "./expected-cashflows";
import { generateCashflowSchedule, type FixedRateTerms } from "./fixed-income";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { createRate } from "./rate";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

const PYG = currency("PYG");
const USD = currency("USD");

const terms: FixedRateTerms = {
  principal: createMoney("100000000", PYG),
  startDate: d("2026-01-15"),
  maturityDate: d("2026-04-15"),
  rate: createRate("0.095"),
  couponFrequency: "monthly",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  earlyRedemption: { type: "not_allowed" },
};

function plan(): PlannedCashflow[] {
  const schedule = generateCashflowSchedule({
    terms,
    calendar: createBusinessDayCalendar({ weekendDays: [6, 7], holidays: [] }),
  });
  if (!schedule.ok) throw new Error(schedule.error.code);
  return planExpectedCashflows(schedule.value);
}

describe("planExpectedCashflows", () => {
  it("rounds each coupon to the currency's minor units and adds the principal at maturity", () => {
    const planned = plan();
    expect(
      planned.map(({ kind, unadjustedDate, dueDate, amount }) => [
        kind,
        unadjustedDate,
        dueDate,
        amount.amount.toFixed(),
      ]),
    ).toEqual([
      // 31 days: 100,000,000 × 9.5% × 31/365 = 806,849.3… → 806,849 (PYG has no decimals)
      ["coupon", "2026-02-15", "2026-02-16", "806849"],
      // 28 days: 728,767.1… → 728,767
      ["coupon", "2026-03-15", "2026-03-16", "728767"],
      // 31 days
      ["coupon", "2026-04-15", "2026-04-15", "806849"],
      ["principal", "2026-04-15", "2026-04-15", "100000000"],
    ]);
  });
});

function stored(
  planned: PlannedCashflow,
  overrides: Partial<StoredCashflow<string>> = {},
): StoredCashflow<string> {
  return {
    id: `${planned.kind}-${planned.unadjustedDate}`,
    ...planned,
    status: "expected",
    termsHash: "h1",
    ...overrides,
  };
}

describe("diffExpectedCashflows", () => {
  it("inserts everything the first time and nothing when re-run with the same hash", () => {
    const planned = plan();
    expect(diffExpectedCashflows({ existing: [], planned, termsHash: "h1" })).toEqual({
      toInsert: planned,
      toUpdate: [],
      toCancel: [],
    });
    const existing = planned.map((row) => stored(row));
    expect(diffExpectedCashflows({ existing, planned, termsHash: "h1" })).toEqual({
      toInsert: [],
      toUpdate: [],
      toCancel: [],
    });
  });

  it("updates open rows when terms change, but never settled ones", () => {
    const planned = plan();
    const [first, second, third, principal] = planned;
    if (first === undefined || second === undefined || third === undefined || principal === undefined)
      throw new Error("plan");
    const existing = [
      stored(first, { status: "paid" }),
      stored(second, { status: "partial" }),
      stored(third),
      stored(principal),
    ];
    const changed = planned.map((row) => ({ ...row, amount: createMoney(row.amount.amount.plus(1), PYG) }));
    const diff = diffExpectedCashflows({ existing, planned: changed, termsHash: "h2" });
    expect(diff.toInsert).toEqual([]);
    expect(diff.toCancel).toEqual([]);
    expect(diff.toUpdate.map(({ id }) => id)).toEqual(["coupon-2026-04-15", "principal-2026-04-15"]);
  });

  it("cancels open rows that are no longer due and revives cancelled ones that are again", () => {
    const planned = plan();
    const [first, , , principal] = planned;
    if (first === undefined || principal === undefined) throw new Error("plan");
    const gone = stored({ ...first, unadjustedDate: d("2026-02-10") });
    const revived = stored(principal, { status: "cancelled" });
    const diff = diffExpectedCashflows({
      existing: [
        gone,
        revived,
        stored(first, { id: "old-paid", status: "paid", unadjustedDate: d("2026-01-31") }),
      ],
      planned,
      termsHash: "h1",
    });
    expect(diff.toCancel).toEqual(["coupon-2026-02-10"]);
    expect(diff.toUpdate.map(({ id }) => id)).toEqual(["principal-2026-04-15"]);
    expect(diff.toInsert).toHaveLength(3);
  });
});

describe("classifyCashflowStatus", () => {
  const expected = createMoney("806849", PYG);
  const dueDate = d("2026-02-16");
  const classify = (received: string, asOf: string, amount = expected) =>
    classifyCashflowStatus({
      expected: amount,
      received: createMoney(received, amount.currency),
      dueDate,
      asOf: d(asOf),
    });

  it("is expected until the due date, then late, then missed", () => {
    expect(classify("0", "2026-02-16")).toBe("expected");
    expect(classify("0", "2026-02-17")).toBe("late");
    expect(classify("0", "2026-03-18")).toBe("late"); // 30 days after
    expect(classify("0", "2026-03-19")).toBe("missed");
  });

  it("is paid within one minor unit of rounding, partial below that", () => {
    expect(classify("806849", "2026-02-16")).toBe("paid");
    expect(classify("806848", "2026-02-20")).toBe("paid");
    expect(classify("806847", "2026-02-20")).toBe("partial");
    expect(classify("900000", "2026-02-20")).toBe("paid");
    expect(classify("10.00", "2026-02-20", createMoney("10.02", USD))).toBe("partial");
    expect(classify("10.01", "2026-02-20", createMoney("10.02", USD))).toBe("paid");
  });

  it("can't compare amounts in different currencies", () => {
    expect(() =>
      classifyCashflowStatus({ expected, received: createMoney("1", USD), dueDate, asOf: dueDate }),
    ).toThrow();
  });
});

describe("canKeepRecordedPayments", () => {
  const recorded = (index: number, status: StoredCashflow<string>["status"], amount?: string) => {
    const row = plan()[index];
    if (row === undefined) throw new Error("row");
    return { ...row, status, ...(amount === undefined ? {} : { amount: createMoney(amount, PYG) }) };
  };

  it("keeps a coupon received in full, whatever the corrected amount is", () => {
    expect(canKeepRecordedPayments({ existing: [recorded(0, "paid", "8068493")], planned: plan() })).toBe(
      true,
    );
  });

  it("ignores payments that weren't received", () => {
    const unpaid = (["expected", "late", "missed", "cancelled"] as const).map((status) => ({
      ...recorded(0, status),
      unadjustedDate: d("2026-02-20"),
    }));
    expect(canKeepRecordedPayments({ existing: unpaid, planned: plan() })).toBe(true);
  });

  it("refuses a partial payment, and one whose date is no longer due", () => {
    expect(canKeepRecordedPayments({ existing: [recorded(0, "partial")], planned: plan() })).toBe(false);
    const moved = { ...recorded(0, "paid"), unadjustedDate: d("2026-02-20") };
    expect(canKeepRecordedPayments({ existing: [moved], planned: plan() })).toBe(false);
  });

  it("refuses a different principal once it was returned", () => {
    expect(canKeepRecordedPayments({ existing: [recorded(3, "paid")], planned: plan() })).toBe(true);
    expect(canKeepRecordedPayments({ existing: [recorded(3, "paid", "10000000")], planned: plan() })).toBe(
      false,
    );
  });
});
