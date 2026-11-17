// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  createRate,
  Decimal,
  parseCurrencyCode,
  parseIsoDate,
  type CurrencyCode,
  type IsoDate,
} from "@tego/core";
import { describe, expect, it } from "vitest";

import { formatDecimal } from "./format-decimal";
import { formatIsoDate } from "./format-iso-date";
import { formatMoney } from "./format-money";
import { formatPercent } from "./format-percent";
import { formatYearMonth } from "./format-year-month";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

/** Intl separates the currency symbol and compact suffixes with a non-breaking space. */
const NBSP = "\u00a0";

const PYG = currency("PYG");
const USD = currency("USD");

describe("formatMoney", () => {
  it("formats guaraníes the Paraguayan way, with no decimals and grouping always on", () => {
    expect(formatMoney(createMoney("228300000", PYG), { locale: "es-PY" })).toBe(`₲${NBSP}228.300.000`);
    expect(formatMoney(createMoney("5000", PYG), { locale: "es-PY" })).toBe(`₲${NBSP}5.000`);
  });

  it("rounds half-even to the currency's minor units at display time", () => {
    expect(formatMoney(createMoney("2500.5", PYG), { locale: "es-PY" })).toBe(`₲${NBSP}2.500`);
    expect(formatMoney(createMoney("2.345", USD), { locale: "en-US" })).toBe("$2.34");
    expect(formatMoney(createMoney("10", USD), { locale: "en-US" })).toBe("$10.00");
  });

  it("formats huge amounts exactly (no float on the way)", () => {
    expect(formatMoney(createMoney("12345678901234567.89", USD), { locale: "en-US" })).toBe(
      "$12,345,678,901,234,567.89",
    );
  });

  it("supports compact and signed output", () => {
    expect(formatMoney(createMoney("71700000", PYG), { locale: "es-PY", isCompact: true })).toBe(
      `₲71,7${NBSP}M`,
    );
    expect(formatMoney(createMoney("-16376", PYG), { locale: "es-PY", isSigned: true })).toBe(
      `₲${NBSP}-16.376`,
    );
    expect(formatMoney(createMoney("16376.07", USD), { locale: "en-US", isSigned: true })).toBe(
      "+$16,376.07",
    );
  });
});

describe("formatPercent", () => {
  it("formats fractions as localized percentages", () => {
    expect(formatPercent(createRate("0.0253"), { locale: "es-PY" })).toBe("2,53%");
    expect(formatPercent(createRate("0.0253"), { locale: "es-PY", isSigned: true })).toBe("+2,53%");
  });
});

describe("formatIsoDate", () => {
  it("formats calendar dates without time-zone shifts", () => {
    expect(formatIsoDate(isoDate("2026-07-01"), { locale: "es-PY" })).toBe("1 de julio de 2026");
    expect(formatIsoDate(isoDate("2026-12-31"), { locale: "en-US", dateStyle: "short" })).toBe("12/31/26");
  });
});

describe("formatDecimal", () => {
  it("keeps a rate's decimals instead of rounding it like money", () => {
    expect(formatDecimal(new Decimal("6060.86"), { locale: "es-PY" })).toBe("6.060,86");
    expect(formatDecimal(new Decimal("0.90843"), { locale: "en-US" })).toBe("0.90843");
  });
});

describe("formatYearMonth", () => {
  it("names the month and year in the locale, from a month or any date in it", () => {
    expect(formatYearMonth("2026-07", { locale: "es-PY" })).toBe("julio de 2026");
    expect(formatYearMonth("2027-01-15", { locale: "es-PY" })).toBe("enero de 2027");
    expect(() => formatYearMonth("julio", { locale: "es-PY" })).toThrow(RangeError);
  });
});
