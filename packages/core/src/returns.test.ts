// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Decimal } from "./decimal";
import { addDays, calculateDaysBetween, parseIsoDate, type IsoDate } from "./iso-date";
import { calculateTwr, calculateXirr, type DatedAmount } from "./returns";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

const flow = (date: string, amount: string): DatedAmount => ({ date: d(date), amount: new Decimal(amount) });

function xirr(flows: readonly DatedAmount[]): Decimal {
  const result = calculateXirr(flows);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

describe("calculateXirr (spreadsheet convention: days / 365)", () => {
  it("matches the published spreadsheet reference example", () => {
    const result = xirr([
      flow("2008-01-01", "-10000"),
      flow("2008-03-01", "2750"),
      flow("2008-10-30", "4250"),
      flow("2009-02-15", "3250"),
      flow("2009-04-01", "2750"),
    ]);
    // Reference: 0.373362535 (37.34%); independently 0.3733625335188315…
    expect(result.minus("0.3733625335188315").abs().lessThan("1e-12")).toBe(true);
  });

  it("is the annualized growth for one investment and one return, in any order of flows", () => {
    const result = xirr([flow("2022-01-01", "110"), flow("2020-01-01", "-100")]);
    // 731 days (2020 is a leap year): 1.1^(365/731) − 1
    expect(result.minus("0.048740476828413089383").abs().lessThan("1e-12")).toBe(true);
  });

  it("handles losses, including near-total ones", () => {
    // 2020 is a leap year: 366 days, so 0.5^(365/366) − 1.
    expect(xirr([flow("2020-01-01", "-100"), flow("2021-01-01", "50")]).toNumber()).toBeCloseTo(
      -0.49905218,
      7,
    );
    const nearTotal = xirr([flow("2020-01-01", "-100"), flow("2021-01-01", "0.01")]);
    expect(nearTotal.greaterThan(-1)).toBe(true);
    expect(nearTotal.lessThan("-0.999")).toBe(true);
  });

  it("stays precise for near-total losses (found by the property test)", () => {
    // 505,475 in, 54,020 back after 49 days: about −99.99999% a year. Precision is relative to 1 + r.
    const flows = [flow("2020-01-01", "-505475"), flow("2020-02-19", "54020")];
    const rate = xirr(flows);
    const years = new Decimal(49).dividedBy(365);
    const presentValue = new Decimal(-505475).plus(new Decimal(54020).dividedBy(rate.plus(1).pow(years)));
    expect(presentValue.abs().lessThan("1e-6")).toBe(true);
  });

  it("explains why there's no answer", () => {
    expect(calculateXirr([flow("2020-01-01", "-100")])).toEqual({
      ok: false,
      error: { code: "xirr_invalid_flows" },
    });
    expect(calculateXirr([flow("2020-01-01", "100"), flow("2021-01-01", "50")])).toEqual({
      ok: false,
      error: { code: "xirr_invalid_flows" },
    });
    expect(calculateXirr([flow("2020-01-01", "-100"), flow("2020-01-01", "100")])).toEqual({
      ok: false,
      error: { code: "xirr_invalid_flows" },
    });
  });

  // Decimal powers with fractional exponents are slow; this property needs more than the default 5 s budget
  // when the whole suite runs in parallel with coverage.
  it("finds the rate that makes the flows' present value zero (property)", { timeout: 30_000 }, () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(fc.tuple(fc.integer({ min: 1, max: 3650 }), fc.integer({ min: 1, max: 200_000 })), {
          minLength: 1,
          maxLength: 8,
        }),
        (invested, returns) => {
          const start = d("2020-01-01");
          const flows = [
            { date: start, amount: new Decimal(-invested) },
            ...returns.map(([days, amount]) => ({ date: addDays(start, days), amount: new Decimal(amount) })),
          ];
          const result = calculateXirr(flows);
          if (!result.ok) return; // e.g. returns so small the rate is below the solver's range
          const rate = result.value;
          const presentValue = flows.reduce(
            (sum, { date, amount }) =>
              sum.plus(
                amount.dividedBy(
                  rate.plus(1).pow(new Decimal(calculateDaysBetween(start, date)).dividedBy(365)),
                ),
              ),
            new Decimal(0),
          );
          expect(presentValue.abs().lessThan(new Decimal(invested).times("1e-9"))).toBe(true);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("calculateTwr", () => {
  it("chain-links the period returns between money movements", () => {
    // 100 in; grows to 110; 50 more in (160); falls to 144 at the end.
    const result = calculateTwr([
      { date: d("2025-01-01"), valueBeforeFlow: new Decimal(0), flow: new Decimal(100) },
      { date: d("2025-07-01"), valueBeforeFlow: new Decimal(110), flow: new Decimal(50) },
      { date: d("2026-01-01"), valueBeforeFlow: new Decimal(144), flow: new Decimal(0) },
    ]);
    if (!result.ok) throw new Error(result.error.code);
    // 1.10 × (144 / 160) − 1 = −0.01, regardless of the money added halfway.
    expect(result.value.cumulative.equals("-0.01")).toBe(true);
    // Exactly one year: annualized equals cumulative.
    expect(result.value.annualized?.minus("-0.01").abs().lessThan("1e-30")).toBe(true);
  });

  it("doesn't annualize periods shorter than a year", () => {
    const result = calculateTwr([
      { date: d("2026-01-01"), valueBeforeFlow: new Decimal(0), flow: new Decimal(100) },
      { date: d("2026-04-01"), valueBeforeFlow: new Decimal(102), flow: new Decimal(0) },
    ]);
    expect(result.ok && result.value.cumulative.equals("0.02")).toBe(true);
    expect(result.ok && result.value.annualized).toBeUndefined();
  });

  it("counts a withdrawal as money out, not as a loss", () => {
    // 100 grows to 110, 10 is paid out (a coupon), then the remaining 100 grows to 105.
    const result = calculateTwr([
      { date: d("2025-01-01"), valueBeforeFlow: new Decimal(0), flow: new Decimal(100) },
      { date: d("2025-07-01"), valueBeforeFlow: new Decimal(110), flow: new Decimal(-10) },
      { date: d("2025-12-31"), valueBeforeFlow: new Decimal(105), flow: new Decimal(0) },
    ]);
    expect(result.ok && result.value.cumulative.equals("0.155")).toBe(true);
  });

  it("needs a start and an end, in date order", () => {
    expect(
      calculateTwr([{ date: d("2026-01-01"), valueBeforeFlow: new Decimal(0), flow: new Decimal(1) }]),
    ).toEqual({
      ok: false,
      error: { code: "twr_invalid_points" },
    });
    expect(
      calculateTwr([
        { date: d("2026-02-01"), valueBeforeFlow: new Decimal(0), flow: new Decimal(1) },
        { date: d("2026-01-01"), valueBeforeFlow: new Decimal(1), flow: new Decimal(0) },
      ]),
    ).toEqual({ ok: false, error: { code: "twr_invalid_points" } });
  });
});
