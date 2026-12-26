// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { COUNTRY_CODES, isCountryCode } from "./country-code";

describe("country codes", () => {
  it("are the 249 of ISO 3166-1, once each, and all have a name", () => {
    const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
    expect(new Set(COUNTRY_CODES).size).toBe(249);
    expect(COUNTRY_CODES.filter((code) => names.of(code) === undefined)).toEqual([]);
  });

  it("don't include regions, invented codes or lowercase", () => {
    expect(["PY", "US", "EU", "ZZ", "py", ""].map(isCountryCode)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });
});
