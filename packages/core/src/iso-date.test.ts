// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  addYears,
  calculateDaysBetween,
  compareIsoDates,
  createIsoDate,
  getDayOfWeek,
  isAfter,
  isBefore,
  parseIsoDate,
  type IsoDate,
} from "./iso-date";

function date(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(`bad test date ${value}`);
  return parsed.value;
}

describe("parseIsoDate", () => {
  it("accepts calendar dates in YYYY-MM-DD form", () => {
    expect(parseIsoDate("2026-07-01")).toEqual({ ok: true, value: "2026-07-01" });
    expect(parseIsoDate("2024-02-29")).toEqual({ ok: true, value: "2024-02-29" });
  });

  it("rejects impossible dates, timestamps and other formats", () => {
    for (const value of [
      "2026-02-29",
      "2026-13-01",
      "2026-00-10",
      "2026-7-1",
      "2026-07-01T00:00:00Z",
      "01/07/2026",
      "",
    ]) {
      expect(parseIsoDate(value)).toEqual({
        ok: false,
        error: { code: "invalid_iso_date", details: { value } },
      });
    }
  });
});

describe("date arithmetic", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays(date("2026-12-31"), 1)).toBe("2027-01-01");
    expect(addDays(date("2024-03-01"), -1)).toBe("2024-02-29");
  });

  it("adds months clamping to the end of the month", () => {
    expect(addMonths(date("2026-01-31"), 1)).toBe("2026-02-28");
    expect(addMonths(date("2024-01-31"), 1)).toBe("2024-02-29");
    expect(addMonths(date("2026-08-15"), -8)).toBe("2025-12-15");
  });

  it("adds years clamping Feb 29", () => {
    expect(addYears(date("2024-02-29"), 1)).toBe("2025-02-28");
  });

  it("counts actual days between dates", () => {
    expect(calculateDaysBetween(date("2026-01-01"), date("2027-01-01"))).toBe(365);
    expect(calculateDaysBetween(date("2024-01-01"), date("2025-01-01"))).toBe(366);
    expect(calculateDaysBetween(date("2026-07-10"), date("2026-07-01"))).toBe(-9);
  });

  it("compares dates", () => {
    expect(compareIsoDates(date("2026-01-01"), date("2026-01-02"))).toBe(-1);
    expect(compareIsoDates(date("2026-01-02"), date("2026-01-02"))).toBe(0);
    expect(isBefore(date("2025-12-31"), date("2026-01-01"))).toBe(true);
    expect(isAfter(date("2025-12-31"), date("2026-01-01"))).toBe(false);
  });

  it("returns the ISO day of week (1 = Monday … 7 = Sunday)", () => {
    expect(getDayOfWeek(date("2026-11-15"))).toBe(7);
    expect(getDayOfWeek(date("2026-11-16"))).toBe(1);
  });

  it("builds dates from parts and rejects invalid parts", () => {
    expect(createIsoDate({ year: 2026, month: 7, day: 1 })).toEqual({ ok: true, value: "2026-07-01" });
    expect(createIsoDate({ year: 2026, month: 2, day: 30 }).ok).toBe(false);
  });

  it("round-trips: adding then subtracting days returns the original date (property)", () => {
    const dateArbitrary = fc
      .date({
        min: new Date("1900-01-01T00:00:00Z"),
        max: new Date("2200-12-31T00:00:00Z"),
        noInvalidDate: true,
      })
      .map((d) => d.toISOString().slice(0, 10));
    fc.assert(
      fc.property(dateArbitrary, fc.integer({ min: -20000, max: 20000 }), (value, days) => {
        const start = date(value);
        const shifted = addDays(start, days);
        expect(addDays(shifted, -days)).toBe(start);
        expect(calculateDaysBetween(start, shifted)).toBe(days);
        expect(parseIsoDate(shifted)).toEqual({ ok: true, value: shifted });
      }),
    );
  });
});
