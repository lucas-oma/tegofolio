// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createBusinessDayCalendar, NO_HOLIDAYS_CALENDAR } from "./business-day-calendar";
import { parseCurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { planExpectedCashflows, type PlannedCashflow } from "./expected-cashflows";
import { generateCashflowSchedule, type FixedRateTerms } from "./fixed-income";
import {
  calculateFixedIncomeReturns,
  createFixedIncomeValuation,
  type ExpectedPaymentInput,
  type ReceiptInput,
} from "./fixed-income-returns";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { createRate } from "./rate";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

const pyg = parseCurrencyCode("PYG");
if (!pyg.ok) throw new Error("PYG");
const PYG = pyg.value;

const atMaturity: FixedRateTerms = {
  principal: createMoney("100000000", PYG),
  startDate: d("2026-01-01"),
  maturityDate: d("2027-01-01"),
  rate: createRate("0.095"),
  couponFrequency: "at_maturity",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "none",
  earlyRedemption: { type: "not_allowed" },
};

/** Expected payments for terms, with ids `<kind>-<date>`, as stored after a sync. */
function expectedFor(
  terms: FixedRateTerms,
  calendar = NO_HOLIDAYS_CALENDAR,
): (ExpectedPaymentInput & PlannedCashflow)[] {
  const schedule = generateCashflowSchedule({ terms, calendar });
  if (!schedule.ok) throw new Error(schedule.error.code);
  return planExpectedCashflows(schedule.value).map((row) => ({
    id: `${row.kind}-${row.unadjustedDate}`,
    ...row,
  }));
}

function receipt(cashflowId: string, date: string, cash: string, tax = "0"): ReceiptInput {
  return { cashflowId, date: d(date), cash: new Decimal(cash), tax: new Decimal(tax) };
}

function returnsOf(
  terms: FixedRateTerms,
  receipts: readonly ReceiptInput[],
  asOf: string,
  calendar = NO_HOLIDAYS_CALENDAR,
) {
  const valuation = createFixedIncomeValuation({
    terms,
    calendar,
    expected: expectedFor(terms, calendar),
    receipts,
  });
  return calculateFixedIncomeReturns({ valuations: [valuation], currency: PYG, asOf: d(asOf) });
}

const close = (actual: Decimal | undefined, expected: string, tolerance = "1e-10") => {
  expect(actual?.minus(expected).abs().lessThan(tolerance), `${actual?.toString()} vs ${expected}`).toBe(
    true,
  );
};

describe("fixed-income returns", () => {
  it("held to maturity and paid in full: XIRR and TWR are the contract rate", () => {
    const result = returnsOf(
      atMaturity,
      [
        receipt("coupon-2027-01-01", "2027-01-01", "9500000"),
        receipt("principal-2027-01-01", "2027-01-01", "100000000"),
      ],
      "2027-01-01",
    );
    close(result.xirr.ok ? result.xirr.value : undefined, "0.095");
    close(result.twr.ok ? result.twr.value.cumulative : undefined, "0.095");
  });

  it("is net of tax withheld", () => {
    const result = returnsOf(
      atMaturity,
      [
        receipt("coupon-2027-01-01", "2027-01-01", "8550000", "950000"),
        receipt("principal-2027-01-01", "2027-01-01", "100000000"),
      ],
      "2027-01-01",
    );
    close(result.xirr.ok ? result.xirr.value : undefined, "0.0855");
    close(result.twr.ok ? result.twr.value.cumulative : undefined, "0.0855");
  });

  it("before maturity, values the deposit at principal plus interest earned so far", () => {
    // 182 days in: 100,000,000 × (1 + 9.5% × 182/365)
    const result = returnsOf(atMaturity, [], "2026-07-02");
    close(result.xirr.ok ? result.xirr.value : undefined, "0.0972626255218228557469");
    close(result.value.amount, "104736986.3013698630136986301369863013699", "1e-20");
  });

  it("monthly coupons received when due (moved off weekends) give the reinvestment-free XIRR", () => {
    const monthly: FixedRateTerms = {
      ...atMaturity,
      startDate: d("2026-01-15"),
      maturityDate: d("2026-07-15"),
      couponFrequency: "monthly",
      businessDayConvention: "following",
    };
    const calendar = createBusinessDayCalendar({ weekendDays: [6, 7], holidays: [] });
    const expected = expectedFor(monthly, calendar);
    const receipts = expected.map((row) => receipt(row.id, row.dueDate, row.amount.amount.toFixed()));
    const result = returnsOf(monthly, receipts, "2026-07-15", calendar);
    close(result.xirr.ok ? result.xirr.value : undefined, "0.0992415466388165626027");
  });

  it("counts a payment owed but not received yet as part of the value", () => {
    // Matured, nothing received yet: the 109,500,000 owed is still the value, so the return is unchanged.
    const owed = returnsOf(atMaturity, [], "2027-01-15");
    expect(owed.value.amount.equals("109500000")).toBe(true);
  });

  it("owes only the remainder of a partial payment, never a negative amount, and ignores receipts before the start", () => {
    const valuation = createFixedIncomeValuation({
      terms: atMaturity,
      calendar: NO_HOLIDAYS_CALENDAR,
      expected: expectedFor(atMaturity),
      receipts: [
        receipt("coupon-2027-01-01", "2027-01-02", "5000000"),
        receipt("principal-2027-01-01", "2027-01-02", "100000001"),
        receipt("coupon-2027-01-01", "2025-06-01", "999"),
      ],
    });
    // Coupon: 9,500,000 − 5,000,000 still owed; principal overpaid by 1 counts as settled, not as −1.
    expect(valuation.valueOn(d("2027-01-02")).equals("4500000")).toBe(true);
    expect([...valuation.cashReceivedByDate(d("2027-12-31")).keys()]).toEqual(["2027-01-02"]);
  });

  it("combines several deposits in one currency", () => {
    const second: FixedRateTerms = {
      ...atMaturity,
      principal: createMoney("50000000", PYG),
      rate: createRate("0.08"),
    };
    const valuations = [atMaturity, second].map((terms) =>
      createFixedIncomeValuation({
        terms,
        calendar: NO_HOLIDAYS_CALENDAR,
        expected: expectedFor(terms),
        receipts: [],
      }),
    );
    const result = calculateFixedIncomeReturns({ valuations, currency: PYG, asOf: d("2027-01-01") });
    // 150,000,000 → 109,500,000 + 54,000,000 = 163,500,000 after exactly one year: 9%.
    close(result.xirr.ok ? result.xirr.value : undefined, "0.09");
    close(result.twr.ok ? result.twr.value.cumulative : undefined, "0.09");
    expect(result.value.amount.equals("163500000")).toBe(true);
  });

  it("ignores deposits in other currencies", () => {
    const usd = parseCurrencyCode("USD");
    if (!usd.ok) throw new Error("USD");
    const dollars: FixedRateTerms = { ...atMaturity, principal: createMoney("10000", usd.value) };
    const valuations = [atMaturity, dollars].map((terms) =>
      createFixedIncomeValuation({
        terms,
        calendar: NO_HOLIDAYS_CALENDAR,
        expected: expectedFor(terms),
        receipts: [],
      }),
    );
    const result = calculateFixedIncomeReturns({ valuations, currency: PYG, asOf: d("2027-01-01") });
    expect(result.value.amount.equals("109500000")).toBe(true);
  });

  it("has no return before the money goes in", () => {
    const result = returnsOf(atMaturity, [], "2025-12-31");
    expect(result.xirr.ok).toBe(false);
    expect(result.twr.ok).toBe(false);
    expect(result.value.amount.isZero()).toBe(true);
  });
});

describe("a failed issuer (ADR-0028 §3)", () => {
  const quarterly: FixedRateTerms = { ...atMaturity, couponFrequency: "quarterly" };
  const valueOf = (terms: FixedRateTerms, on: string, frozenOn?: string, receipts: ReceiptInput[] = []) => {
    const { principal, interest } = createFixedIncomeValuation({
      terms,
      calendar: NO_HOLIDAYS_CALENDAR,
      expected: expectedFor(terms),
      receipts,
      frozenOn: frozenOn === undefined ? undefined : d(frozenOn),
    }).amountsOn(d(on));
    return [principal.toFixed(), interest.toFixed(0)];
  };

  it("stops earning on the failure date, and keeps the principal past its maturity", () => {
    // 100,000,000 × 9.5% × 181/365
    const frozen = ["100000000", "4710959"];
    expect(valueOf(atMaturity, "2026-07-01")).toEqual(frozen);
    expect(valueOf(atMaturity, "2026-09-01", "2026-07-01")).toEqual(frozen);
    expect(valueOf(atMaturity, "2027-06-01", "2026-07-01")).toEqual(frozen);
    expect(valueOf(atMaturity, "2026-06-01", "2026-07-01")).toEqual(valueOf(atMaturity, "2026-06-01"));
  });

  it("still owes the coupons due before the failure, until they arrive", () => {
    // Coupons of 1 April (90 days) and 1 July (91 days) unpaid, then 31 days of accrual.
    const [, unpaid] = valueOf(quarterly, "2026-12-01", "2026-08-01");
    const received = [receipt("coupon-2026-04-01", "2026-10-01", "2342466")];
    const [, afterReceipt] = valueOf(quarterly, "2026-12-01", "2026-08-01", received);
    expect(Number(unpaid)).toBeCloseTo((100_000_000 * 0.095 * 212) / 365, -1);
    expect(Number(unpaid) - Number(afterReceipt)).toBe(2342466);
  });

  it("splits a matured, unpaid deposit into principal and interest", () => {
    expect(valueOf(atMaturity, "2027-02-01")).toEqual(["100000000", "9500000"]);
  });
});
