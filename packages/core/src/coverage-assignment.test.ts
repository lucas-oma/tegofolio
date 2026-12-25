// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { findSchemeForPosition, takeCoverageUnitFraction } from "./coverage-assignment";
import { type CoverageUnit } from "./coverage-types";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type InsuranceScheme, type SchemeVersion } from "./insurance-scheme";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";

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

function scheme(id: string, jurisdiction: string, rules: Partial<SchemeVersion>): InsuranceScheme {
  return {
    id,
    jurisdiction,
    name: id,
    law: "None",
    administrator: "None",
    source: { note: "Synthetic" },
    overrides: [],
    versions: [
      {
        effectiveFrom: d("2026-01-01"),
        cap: { type: "unlimited" },
        scope: "per_person_per_institution",
        aggregation: "sum_all_eligible",
        debtNetting: "none",
        coveredBase: "principal_plus_accrued",
        jointAccounts: { method: "equal_shares" },
        coveredInstrumentTypes: ["time_deposit"],
        excludedInstrumentTypes: [],
        excludedParties: [],
        fullCoverageExceptions: [],
        payoutCurrency: "deposit_currency",
        resolutionMechanisms: ["cash_payout"],
        memberInstitutionTypes: ["bank"],
        memberOverrides: [],
        sources: {},
        ...rules,
      },
    ],
  };
}

const custody = scheme("XX-CUSTODY", "xx", {
  coveredBase: "market_value",
  coveredInstrumentTypes: ["stock"],
  memberInstitutionTypes: ["broker"],
});
const deposits = scheme("XX-DEPOSITS", "xx", {});
const foreign = scheme("YY-DEPOSITS", "yy", {});
const schemes = [custody, foreign, deposits];

const bank = { institutionId: "bank", type: "bank", jurisdiction: "xx" } as const;
const broker = { institutionId: "broker", type: "broker", jurisdiction: "xx" } as const;
const cooperative = { institutionId: "coop", type: "cooperative", jurisdiction: "xx" } as const;
const asOf = d("2026-06-15");

describe("findSchemeForPosition", () => {
  it("covers a deposit by its issuer's scheme even when a broker holds it", () => {
    expect(
      findSchemeForPosition({ schemes, asOf, instrumentType: "time_deposit", issuer: bank, holder: broker }),
    ).toEqual({ scheme: deposits, institution: bank, isMember: true });
  });

  it("covers securities by the custody scheme of the institution that holds them", () => {
    expect(
      findSchemeForPosition({ schemes, asOf, instrumentType: "stock", issuer: bank, holder: broker }),
    ).toEqual({ scheme: custody, institution: broker, isMember: true });
  });

  it("keeps an uncovered product under the scheme its issuer belongs to", () => {
    expect(
      findSchemeForPosition({
        schemes,
        asOf,
        instrumentType: "bank_subordinated_bond",
        issuer: bank,
        holder: bank,
      }),
    ).toEqual({ scheme: deposits, institution: bank, isMember: true });
  });

  it("says when the institution belongs to no scheme of its own country", () => {
    expect(
      findSchemeForPosition({
        schemes,
        asOf,
        instrumentType: "cooperative_deposit",
        issuer: cooperative,
        holder: cooperative,
      }),
    ).toEqual({ scheme: deposits, institution: cooperative, isMember: false });
  });

  it("finds nothing when the country's data doesn't reach the date", () => {
    const options = { schemes, instrumentType: "time_deposit", issuer: bank, holder: bank } as const;
    expect(findSchemeForPosition({ ...options, asOf: d("2025-12-31") })).toBeUndefined();
    expect(
      findSchemeForPosition({
        ...options,
        asOf,
        issuer: { ...bank, jurisdiction: "zz" },
        holder: { ...bank, jurisdiction: "zz" },
      }),
    ).toBeUndefined();
  });
});

describe("takeCoverageUnitFraction", () => {
  const BRL = currency("BRL");
  const brl = (amount: string) => createMoney(amount, BRL);
  const unit: CoverageUnit = {
    ownerId: null,
    institutionKey: "broker",
    ownershipCategory: null,
    accountId: "account",
    cap: { type: "limited", amount: brl("100") },
    total: brl("100.03"),
    covered: brl("100"),
    netted: brl("0"),
    uncovered: brl("0.03"),
    uncoveredByReason: [{ reason: "over_cap", amount: brl("0.03") }],
    positions: [
      {
        positionId: "a",
        total: brl("60.02"),
        covered: brl("60"),
        netted: brl("0"),
        uncovered: brl("0.02"),
      },
      {
        positionId: "b",
        total: brl("40.01"),
        covered: brl("40"),
        netted: brl("0"),
        uncovered: brl("0.01"),
      },
    ],
    isNettingOrderAssumed: false,
    isComplete: true,
  };

  it("keeps a part whose amounts still add up exactly", () => {
    const half = takeCoverageUnitFraction(unit, new Decimal("0.5"));
    const parts = [half.covered, half.netted, half.uncovered].map(({ amount }) => amount);
    expect(half.total.amount.toString()).toBe("50.02");
    expect(Decimal.sum(...parts).toString()).toBe("50.02");
    expect(half.uncoveredByReason.map(({ amount }) => amount.amount.toString())).toEqual([
      half.uncovered.amount.toString(),
    ]);
    expect(Decimal.sum(...half.positions.map(({ total }) => total.amount)).toString()).toBe("50.02");
    expect(Decimal.sum(...half.positions.map(({ covered }) => covered.amount)).toString()).toBe(
      half.covered.amount.toString(),
    );
    expect(half.cap).toEqual(unit.cap);
  });

  it("returns the whole unit untouched", () => {
    expect(takeCoverageUnitFraction(unit, new Decimal(1))).toBe(unit);
  });
});
