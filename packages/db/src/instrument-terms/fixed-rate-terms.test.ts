// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode } from "@tego/core";
import { describe, expect, it } from "vitest";

import { parseFixedRateTerms, serializeFixedRateTerms } from "./fixed-rate-terms";

const pyg = parseCurrencyCode("PYG");
if (!pyg.ok) throw new Error("PYG");

const stored = {
  schemaVersion: 1,
  principal: "100000000",
  rate: "0.095",
  startDate: "2026-01-15",
  maturityDate: "2027-01-15",
  couponFrequency: "monthly",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  calendar: { jurisdictionCode: "py", calendarKey: "py_national" },
  earlyRedemption: { type: "reduced_rate", rate: "0.02" },
};

describe("stored fixed-rate terms", () => {
  it("round-trips every early-redemption rule", () => {
    for (const earlyRedemption of [
      { type: "not_allowed" },
      { type: "forfeit_interest_days", days: 90 },
      { type: "reduced_rate", rate: "0.02" },
      { type: "forfeit_accrued_fraction", fraction: "0.5" },
    ]) {
      const parsed = parseFixedRateTerms({ ...stored, earlyRedemption }, pyg.value);
      if (!parsed.ok) throw new Error(parsed.error.details.issues.join("; "));
      expect(serializeFixedRateTerms(parsed.value.terms, parsed.value.calendar)).toEqual({
        ...stored,
        earlyRedemption,
      });
    }
  });

  it("rejects floats, unknown fields and impossible values", () => {
    const cases = [
      { ...stored, principal: 100000000 },
      { ...stored, principal: "0" },
      { ...stored, rate: "-1" },
      { ...stored, dayCount: "act_364" },
      { ...stored, startDate: "2026-02-30" },
      { ...stored, earlyRedemption: { type: "forfeit_accrued_fraction", fraction: "1.5" } },
      { ...stored, extra: true },
      { ...stored, schemaVersion: 2 },
    ];
    for (const value of cases) {
      const parsed = parseFixedRateTerms(value, pyg.value);
      expect(parsed.ok, JSON.stringify(value)).toBe(false);
    }
  });
});
