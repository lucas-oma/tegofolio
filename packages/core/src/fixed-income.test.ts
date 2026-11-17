// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createBusinessDayCalendar, NO_HOLIDAYS_CALENDAR } from "./business-day-calendar";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { calculateYearFraction } from "./day-count";
import { Decimal } from "./decimal";
import { calculateAccruedInterest, generateCashflowSchedule, type FixedRateTerms } from "./fixed-income";
import { addDays, parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney, sumMoney } from "./money";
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
const paraguay2026 = createBusinessDayCalendar({
  weekendDays: [6, 7],
  holidays: [d("2026-06-12"), d("2026-06-22")],
});

const cda: FixedRateTerms = {
  principal: createMoney("100000000", PYG),
  startDate: d("2026-01-15"),
  maturityDate: d("2027-01-15"),
  rate: createRate("0.095"),
  couponFrequency: "at_maturity",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  earlyRedemption: { type: "not_allowed" },
};

/**
 * Exact to 20 decimal places. Results carry 40 significant digits, so the last digit can differ with the
 * order of operations (×5 then ÷365 vs ×(5÷365)); that's far below any currency's smallest unit.
 */
function expectAmount(actual: Decimal, expected: Decimal) {
  expect(actual.minus(expected).abs().lessThan("1e-20")).toBe(true);
}

function schedule(terms: FixedRateTerms, calendar = paraguay2026) {
  const result = generateCashflowSchedule({ terms, calendar });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

describe("generateCashflowSchedule", () => {
  it("pays principal and all interest at maturity", () => {
    const [only, ...rest] = schedule(cda);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({
      accrualStart: "2026-01-15",
      accrualEnd: "2027-01-15",
      paymentDate: "2027-01-15",
    });
    expect(only?.interest).toEqual(createMoney("9500000", PYG));
    expect(only?.principal).toEqual(createMoney("100000000", PYG));
  });

  it("pays monthly coupons, moving payment dates off weekends and holidays", () => {
    const periods = schedule({
      ...cda,
      principal: createMoney("120000000", PYG),
      rate: createRate("0.12"),
      maturityDate: d("2026-07-15"),
      couponFrequency: "monthly",
    });
    expect(periods.map(({ accrualEnd }) => accrualEnd)).toEqual([
      "2026-02-15",
      "2026-03-15",
      "2026-04-15",
      "2026-05-15",
      "2026-06-15",
      "2026-07-15",
    ]);
    // 15 Feb and 15 Mar 2026 are Sundays: paid the next Monday.
    expect(periods.map(({ paymentDate }) => paymentDate)).toEqual([
      "2026-02-16",
      "2026-03-16",
      "2026-04-15",
      "2026-05-15",
      "2026-06-15",
      "2026-07-15",
    ]);
    // Interest accrues on the unadjusted dates: 31 days in the first period.
    expectAmount(
      periods[0]?.interest.amount ?? new Decimal(-1),
      new Decimal("120000000").times("0.12").times(31).dividedBy(365),
    );
    expect(periods.slice(0, -1).every(({ principal }) => principal.amount.isZero())).toBe(true);
    expect(periods.at(-1)?.principal).toEqual(createMoney("120000000", PYG));
  });

  it("starts with a short period when the start date isn't on the coupon cycle", () => {
    const periods = schedule({
      ...cda,
      startDate: d("2026-01-10"),
      maturityDate: d("2026-07-15"),
      couponFrequency: "quarterly",
    });
    expect(periods.map(({ accrualStart, accrualEnd }) => [accrualStart, accrualEnd])).toEqual([
      ["2026-01-10", "2026-01-15"],
      ["2026-01-15", "2026-04-15"],
      ["2026-04-15", "2026-07-15"],
    ]);
  });

  it("keeps month-end dates at month end", () => {
    const periods = schedule(
      { ...cda, startDate: d("2026-03-31"), maturityDate: d("2026-06-30"), couponFrequency: "monthly" },
      NO_HOLIDAYS_CALENDAR,
    );
    expect(periods.map(({ accrualEnd }) => accrualEnd)).toEqual(["2026-04-30", "2026-05-31", "2026-06-30"]);
  });

  it("compounds interest at maturity", () => {
    const [only] = schedule(
      {
        ...cda,
        startDate: d("2026-01-01"),
        maturityDate: d("2028-01-01"),
        rate: createRate("0.10"),
        compounding: "compound",
      },
      NO_HOLIDAYS_CALENDAR,
    );
    // 730 days / 365 = 2 years: 100,000,000 × (1.10² − 1)
    expect(only?.interest.amount.equals(new Decimal("21000000"))).toBe(true);
  });

  it("rejects impossible terms", () => {
    expect(
      generateCashflowSchedule({ terms: { ...cda, maturityDate: cda.startDate }, calendar: paraguay2026 }),
    ).toEqual({
      ok: false,
      error: { code: "invalid_terms", details: { reason: "maturity_not_after_start" } },
    });
    expect(
      generateCashflowSchedule({
        terms: { ...cda, couponFrequency: "monthly", compounding: "compound" },
        calendar: paraguay2026,
      }),
    ).toEqual({
      ok: false,
      error: { code: "invalid_terms", details: { reason: "compound_needs_single_payment" } },
    });
    expect(
      generateCashflowSchedule({
        terms: { ...cda, principal: createMoney("0", PYG) },
        calendar: paraguay2026,
      }),
    ).toEqual({ ok: false, error: { code: "invalid_terms", details: { reason: "principal_not_positive" } } });
  });

  it("simple-interest coupons add up to the interest of the whole term (property)", () => {
    const frequencies = ["monthly", "quarterly", "semiannual", "annual", "at_maturity"] as const;
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3000 }),
        fc.integer({ min: 1, max: 2000 }),
        fc.constantFrom(...frequencies),
        (startOffset, length, couponFrequency) => {
          const startDate = addDays(d("2020-01-01"), startOffset);
          const terms = { ...cda, startDate, maturityDate: addDays(startDate, length), couponFrequency };
          const total = sumMoney(
            schedule(terms, NO_HOLIDAYS_CALENDAR).map(({ interest }) => interest),
            PYG,
          );
          const expected = new Decimal("100000000").times("0.095").times(
            calculateYearFraction({
              start: startDate,
              end: terms.maturityDate,
              convention: "act_365_fixed",
            }),
          );
          expect(total.amount.minus(expected).abs().lessThan("0.000001")).toBe(true);
        },
      ),
    );
  });
});

describe("calculateAccruedInterest", () => {
  it("accrues day by day within the current period", () => {
    const accrued = calculateAccruedInterest({ terms: cda, calendar: paraguay2026, asOf: d("2026-07-15") });
    if (!accrued.ok) throw new Error(accrued.error.code);
    // 181 days of 9.5% on 100,000,000 (unrounded)
    expectAmount(accrued.value.amount, new Decimal("100000000").times("0.095").times(181).dividedBy(365));
  });

  it("compounds accrued interest on a compound deposit", () => {
    const compound = {
      ...cda,
      startDate: d("2026-01-01"),
      maturityDate: d("2028-01-01"),
      compounding: "compound" as const,
    };
    const accrued = calculateAccruedInterest({
      terms: compound,
      calendar: NO_HOLIDAYS_CALENDAR,
      asOf: d("2027-01-01"),
    });
    if (!accrued.ok) throw new Error(accrued.error.code);
    // One full year: 100,000,000 × (1.095¹ − 1)
    expectAmount(accrued.value.amount, new Decimal("9500000"));
  });

  it("restarts after each coupon date", () => {
    const monthly = { ...cda, maturityDate: d("2026-07-15"), couponFrequency: "monthly" as const };
    const accrued = calculateAccruedInterest({
      terms: monthly,
      calendar: paraguay2026,
      asOf: d("2026-03-20"),
    });
    if (!accrued.ok) throw new Error(accrued.error.code);
    // Since the 15 March coupon date: 5 days.
    expectAmount(accrued.value.amount, new Decimal("100000000").times("0.095").times(5).dividedBy(365));
  });

  it("is zero before the start and from maturity on", () => {
    for (const asOf of ["2026-01-01", "2026-01-15", "2027-01-15", "2027-06-01"]) {
      const accrued = calculateAccruedInterest({ terms: cda, calendar: paraguay2026, asOf: d(asOf) });
      expect(accrued.ok && accrued.value.amount.isZero()).toBe(true);
    }
  });
});
