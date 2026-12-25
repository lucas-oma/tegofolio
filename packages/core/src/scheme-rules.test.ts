// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type CapRule, type ParameterSeries, type SchemeVersion } from "./insurance-scheme";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { getCapAt, getCapCurrency, isSchemeMember } from "./scheme-rules";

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

const USD = currency("USD");
const wage: ParameterSeries = {
  id: "wage",
  jurisdiction: "xx",
  description: "Synthetic wage",
  currency: USD,
  values: [
    {
      effectiveFrom: d("2025-01-01"),
      effectiveTo: d("2025-12-31"),
      amount: createMoney("10", USD),
      source: {},
    },
    { effectiveFrom: d("2026-01-01"), amount: createMoney("10.33", USD), source: {} },
  ],
};
const multiple: CapRule = {
  type: "parameter_multiple",
  multiplier: new Decimal("1.5"),
  parameterSeriesId: "wage",
  currency: USD,
};

describe("getCapAt", () => {
  const capAt = (cap: CapRule, asOf: string) => getCapAt(cap, { parameterSeries: [wage], asOf: d(asOf) });

  it("multiplies the parameter value in force, both ends included", () => {
    const fifteen = { ok: true, value: { type: "limited", amount: createMoney("15", USD) } };
    expect(capAt(multiple, "2025-01-01")).toEqual(fifteen);
    expect(capAt(multiple, "2025-12-31")).toEqual(fifteen);
  });

  it("rounds down, so coverage can't exceed the cap", () => {
    // 1.5 × 10.33 = 15.495
    expect(capAt(multiple, "2026-01-01")).toEqual({
      ok: true,
      value: { type: "limited", amount: createMoney("15.49", USD) },
    });
  });

  it("reports a missing value instead of using a neighboring one", () => {
    const error = {
      code: "missing_parameter_value",
      details: { parameterSeriesId: "wage", asOf: "2024-12-31" },
    };
    expect(capAt(multiple, "2024-12-31")).toEqual({ ok: false, error });
  });

  it("handles fixed and unlimited caps", () => {
    const fixed: CapRule = { type: "fixed", amount: createMoney("100", USD) };
    expect(capAt(fixed, "2026-01-01")).toEqual({
      ok: true,
      value: { type: "limited", amount: fixed.amount },
    });
    expect(capAt({ type: "unlimited" }, "2026-01-01")).toEqual({ ok: true, value: { type: "unlimited" } });
    expect([fixed, multiple, { type: "unlimited" } as const].map(getCapCurrency)).toEqual([
      USD,
      USD,
      undefined,
    ]);
  });
});

describe("isSchemeMember", () => {
  const version: SchemeVersion = {
    effectiveFrom: d("2025-01-01"),
    cap: { type: "unlimited" },
    scope: "per_person_per_institution",
    aggregation: "sum_all_eligible",
    debtNetting: "none",
    coveredBase: "principal_only",
    jointAccounts: { method: "equal_shares" },
    coveredInstrumentTypes: [],
    excludedInstrumentTypes: [],
    excludedParties: [],
    fullCoverageExceptions: [],
    payoutCurrency: "deposit_currency",
    resolutionMechanisms: ["cash_payout"],
    memberInstitutionTypes: ["bank"],
    memberOverrides: [
      { institutionId: "left_out", isMember: false },
      { institutionId: "added", isMember: true },
    ],
    sources: {},
  };

  it("follows the institution type unless an override names the institution", () => {
    expect(isSchemeMember(version, { type: "bank" })).toBe(true);
    expect(isSchemeMember(version, { type: "bank", packKey: "other" })).toBe(true);
    expect(isSchemeMember(version, { type: "bank", packKey: "left_out" })).toBe(false);
    expect(isSchemeMember(version, { type: "cooperative" })).toBe(false);
    expect(isSchemeMember(version, { type: "cooperative", packKey: "added" })).toBe(true);
  });
});
