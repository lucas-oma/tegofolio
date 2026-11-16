// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { getMinorUnits, isCurrencyCode, parseCurrencyCode } from "./currency";

describe("parseCurrencyCode", () => {
  it("accepts active ISO 4217 codes", () => {
    const parsed = parseCurrencyCode("PYG");
    expect(parsed).toEqual({ ok: true, value: "PYG" });
  });

  it("rejects unknown, lowercase, or malformed codes", () => {
    for (const value of ["pyg", "XYZ", "US", "USDT", "", " USD"]) {
      expect(parseCurrencyCode(value)).toEqual({
        ok: false,
        error: { code: "invalid_currency_code", details: { value } },
      });
    }
  });

  it("works as a type guard", () => {
    expect(isCurrencyCode("USD")).toBe(true);
    expect(isCurrencyCode("ABC")).toBe(false);
  });
});

describe("getMinorUnits", () => {
  it("returns ISO 4217 minor units", () => {
    const expected = { PYG: 0, USD: 2, BRL: 2, BHD: 3, JPY: 0, CLF: 4 };
    for (const [code, minorUnits] of Object.entries(expected)) {
      const parsed = parseCurrencyCode(code);
      if (!parsed.ok) throw new Error(code);
      expect(getMinorUnits(parsed.value)).toBe(minorUnits);
    }
  });
});
