// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createBusinessDayCalendar, NO_HOLIDAYS_CALENDAR } from "./business-day-calendar";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { estimateEarlyRedemption, generateRolloverTerms } from "./early-redemption";
import { type FixedRateTerms } from "./fixed-income";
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

/** Exact to 20 decimal places (see fixed-income.test.ts). */
function expectAmount(actual: Decimal, expected: Decimal) {
  expect(
    actual.minus(expected).abs().lessThan("1e-20"),
    `${actual.toString()} vs ${expected.toString()}`,
  ).toBe(true);
}

const USD = currency("USD");
// 10,000 at 5%, one year, interest at maturity, ACT/365F. 73 days in → accrued = 10,000 × 5% × 73/365 = 100.
const usCd: FixedRateTerms = {
  principal: createMoney("10000", USD),
  startDate: d("2026-01-01"),
  maturityDate: d("2027-01-01"),
  rate: createRate("0.05"),
  couponFrequency: "at_maturity",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  earlyRedemption: { type: "forfeit_interest_days", days: 90 },
};
const asOf = d("2026-03-15"); // 73 days after the start

function estimate(terms: FixedRateTerms, date = asOf) {
  return estimateEarlyRedemption({ terms, calendar: NO_HOLIDAYS_CALENDAR, asOf: date });
}

function value(terms: FixedRateTerms, date = asOf) {
  const result = estimate(terms, date);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

describe("estimateEarlyRedemption", () => {
  it("forfeits days of interest, which can reach into principal", () => {
    const result = value(usCd);
    expectAmount(result.accruedInterest.amount, new Decimal(100));
    // 90 days of interest: 10,000 × 5% × 90/365 ≈ 123.29, more than the 100 earned.
    const penalty = new Decimal(10000).times("0.05").times(90).dividedBy(365);
    expectAmount(result.penalty.amount, penalty);
    expectAmount(result.total.amount, new Decimal(10100).minus(penalty));
  });

  it("pays a reduced rate instead of the contract rate", () => {
    const result = value({ ...usCd, earlyRedemption: { type: "reduced_rate", rate: createRate("0.01") } });
    // Earned at 1%: 20; penalty = 100 − 20.
    expectAmount(result.penalty.amount, new Decimal(80));
    expectAmount(result.total.amount, new Decimal(10020));
  });

  it("claws back coupons already paid at the contract rate under a reduced rate", () => {
    const monthly: FixedRateTerms = {
      ...usCd,
      couponFrequency: "monthly",
      earlyRedemption: { type: "reduced_rate", rate: createRate("0") },
    };
    const result = value(monthly);
    // Coupons for January and February were paid (31 + 28 days); at 0% all interest is taken back.
    const paid = new Decimal(10000).times("0.05").times(59).dividedBy(365);
    expectAmount(result.couponsPaid.amount, paid);
    expectAmount(result.accruedInterest.amount, new Decimal(10000).times("0.05").times(14).dividedBy(365));
    expectAmount(result.total.amount, new Decimal(10000).minus(paid));
  });

  it("forfeits a fraction of the accrued interest", () => {
    const result = value({
      ...usCd,
      earlyRedemption: { type: "forfeit_accrued_fraction", fraction: new Decimal("0.5") },
    });
    expectAmount(result.penalty.amount, new Decimal(50));
    expectAmount(result.total.amount, new Decimal(10050));
  });

  it("refuses when early redemption isn't allowed, or outside the term", () => {
    expect(estimate({ ...usCd, earlyRedemption: { type: "not_allowed" } })).toEqual({
      ok: false,
      error: { code: "early_redemption_not_allowed" },
    });
    for (const date of ["2026-01-01", "2027-01-01", "2027-02-01"]) {
      expect(estimate(usCd, d(date))).toEqual({
        ok: false,
        error: { code: "invalid_redemption_date", details: { reason: "outside_term" } },
      });
    }
  });
});

describe("generateRolloverTerms", () => {
  const PYG = currency("PYG");
  // Matures Saturday 15 August 2026 (a holiday too); paid Monday 17.
  const cda: FixedRateTerms = {
    principal: createMoney("100000000", PYG),
    startDate: d("2025-08-15"),
    maturityDate: d("2026-08-15"),
    rate: createRate("0.08"),
    couponFrequency: "at_maturity",
    dayCount: "act_365_fixed",
    compounding: "simple",
    businessDayConvention: "following",
    earlyRedemption: { type: "not_allowed" },
  };
  const calendar = createBusinessDayCalendar({ weekendDays: [6, 7], holidays: [d("2026-08-15")] });

  it("reinvests principal and final interest from the payment date", () => {
    const renewed = generateRolloverTerms({
      maturedTerms: cda,
      calendar,
      reinvestInterest: true,
      rate: createRate("0.075"),
      maturityDate: d("2027-08-17"),
    });
    if (!renewed.ok) throw new Error(renewed.error.code);
    expect(renewed.value.startDate).toBe("2026-08-17");
    expect(renewed.value.principal).toEqual(createMoney("108000000", PYG));
    expect(renewed.value.rate.equals("0.075")).toBe(true);
    expect(renewed.value).toMatchObject({ couponFrequency: "at_maturity", dayCount: "act_365_fixed" });
  });

  it("renews the principal only when interest is paid out", () => {
    const renewed = generateRolloverTerms({
      maturedTerms: cda,
      calendar,
      reinvestInterest: false,
      rate: createRate("0.075"),
      maturityDate: d("2027-08-17"),
    });
    expect(renewed.ok && renewed.value.principal).toEqual(createMoney("100000000", PYG));
  });

  it("applies changed terms from the new receipt", () => {
    const renewed = generateRolloverTerms({
      maturedTerms: cda,
      calendar,
      reinvestInterest: false,
      rate: createRate("0.07"),
      maturityDate: d("2028-08-17"),
      overrides: {
        couponFrequency: "semiannual",
        earlyRedemption: { type: "forfeit_interest_days", days: 30 },
      },
    });
    expect(renewed.ok && renewed.value).toMatchObject({
      couponFrequency: "semiannual",
      earlyRedemption: { type: "forfeit_interest_days", days: 30 },
    });
  });

  it("rejects a new maturity that isn't after the renewal date", () => {
    const renewed = generateRolloverTerms({
      maturedTerms: cda,
      calendar,
      reinvestInterest: true,
      rate: createRate("0.075"),
      maturityDate: d("2026-08-17"),
    });
    expect(renewed).toEqual({
      ok: false,
      error: { code: "invalid_terms", details: { reason: "maturity_not_after_start" } },
    });
  });
});
