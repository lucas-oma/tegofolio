// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createBusinessDayCalendar } from "./business-day-calendar";
import { calculateYearFraction } from "./day-count";
import { Decimal } from "./decimal";
import { InvariantViolationError } from "./invariant-violation-error";
import { parseIsoDate, type IsoDate } from "./iso-date";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

function fraction(
  start: string,
  end: string,
  convention: Parameters<typeof calculateYearFraction>[0]["convention"],
) {
  return calculateYearFraction({ start: d(start), end: d(end), convention });
}

const equals = (actual: Decimal, numerator: number, denominator: number) => {
  expect(actual.equals(new Decimal(numerator).dividedBy(denominator))).toBe(true);
};

describe("calculateYearFraction (ISDA 2006 §4.16 example periods)", () => {
  it("ACT/365 Fixed and ACT/360 count actual days", () => {
    equals(fraction("2007-12-28", "2008-02-28", "act_365_fixed"), 62, 365);
    equals(fraction("2007-12-28", "2008-02-28", "act_360"), 62, 360);
    equals(fraction("2007-12-28", "2008-02-29", "act_360"), 63, 360);
  });

  it("ACT/ACT ISDA splits the period by calendar year (4 days of 2007, 58 of leap 2008)", () => {
    const expected = new Decimal(4).dividedBy(365).plus(new Decimal(58).dividedBy(366));
    expect(fraction("2007-12-28", "2008-02-28", "act_act_isda").equals(expected)).toBe(true);
    equals(fraction("2008-01-01", "2009-01-01", "act_act_isda"), 1, 1);
  });

  it("30/360 Bond Basis and 30E/360 treat the 31st differently", () => {
    equals(fraction("2007-12-28", "2008-02-29", "thirty_360"), 61, 360);
    // 30/360: D2 = 31 becomes 30 only when D1 ≥ 30.
    equals(fraction("2008-01-15", "2008-03-31", "thirty_360"), 76, 360);
    equals(fraction("2008-01-30", "2008-03-31", "thirty_360"), 60, 360);
    // 30E/360: D2 = 31 always becomes 30.
    equals(fraction("2008-01-15", "2008-03-31", "thirty_e_360"), 75, 360);
  });

  it("BUS/252 counts business days and needs a calendar", () => {
    const calendar = createBusinessDayCalendar({ weekendDays: [6, 7], holidays: [d("2026-06-12")] });
    const result = calculateYearFraction({
      start: d("2026-06-08"),
      end: d("2026-06-15"),
      convention: "bus_252",
      calendar,
    });
    equals(result, 4, 252);
    expect(() => fraction("2026-06-08", "2026-06-15", "bus_252")).toThrow(InvariantViolationError);
  });

  it("is zero for an empty period and negative when reversed", () => {
    equals(fraction("2026-01-01", "2026-01-01", "act_365_fixed"), 0, 1);
    equals(fraction("2026-01-31", "2026-01-01", "act_365_fixed"), -30, 365);
  });
});
