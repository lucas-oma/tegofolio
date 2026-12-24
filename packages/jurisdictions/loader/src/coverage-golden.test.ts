// SPDX-License-Identifier: AGPL-3.0-only
import {
  createExchangeRate,
  createMoney,
  evaluateSchemeCoverage,
  parseCurrencyCode,
  parseIsoDate,
  type CoverageInput,
  type CoverageInstitution,
  type CoveragePosition,
  type CoverageUnit,
  type CurrencyCode,
  type InsuranceScheme,
  type IsoDate,
  type Money,
  type SchemeCoverage,
} from "@tego/core";
import { beforeAll, describe, expect, it } from "vitest";

import { type JurisdictionPack } from "./load-jurisdiction-pack";
import { loadJurisdictionRegistry } from "./load-jurisdiction-registry";

/*
 * Golden coverage cases per jurisdiction (ADR-0027 §8), evaluated with the committed pack rules.
 * Expected amounts are worked out by hand from the rules, never copied from the engine's output.
 */

function isoDate(value: string): IsoDate {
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
const USD = currency("USD");
const pyg = (amount: string): Money => createMoney(amount, PYG);
const usd = (amount: string): Money => createMoney(amount, USD);
const millions = (amount: string): Money => createMoney(pyg(amount).amount.times("1000000"), PYG);
const usdPyg = createExchangeRate(USD, PYG, "6060");

const bankA: CoverageInstitution = { institutionId: "bank-a", type: "bank" };
const bankB: CoverageInstitution = { institutionId: "bank-b", type: "bank" };
const FAILURE_DATE = isoDate("2026-11-03");

let packs: readonly JurisdictionPack[] = [];

beforeAll(async () => {
  const loaded = await loadJurisdictionRegistry({});
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
  packs = loaded.value;
});

function findScheme(id: string): InsuranceScheme {
  const scheme = packs.flatMap(({ schemes }) => schemes).find((candidate) => candidate.id === id);
  if (scheme === undefined) throw new Error(id);
  return scheme;
}

let nextId = 0;
function position(
  overrides: Partial<CoveragePosition> & Pick<CoveragePosition, "principal">,
): CoveragePosition {
  nextId += 1;
  const id = `p${String(nextId).padStart(4, "0")}`;
  return {
    positionId: id,
    accountId: `account-${id}`,
    institution: bankA,
    instrumentType: "time_deposit",
    owners: [{ ownerId: "ana" }],
    ...overrides,
  };
}

function evaluate(
  scheme: InsuranceScheme,
  input: Partial<CoverageInput> & Pick<CoverageInput, "positions">,
): SchemeCoverage {
  const result = evaluateSchemeCoverage({
    scheme,
    parameterSeries: packs.flatMap(({ parameterSeries }) => parameterSeries),
    asOf: FAILURE_DATE,
    reportingCurrency: PYG,
    rates: [usdPyg],
    debts: [],
    exclusions: [],
    payouts: [],
    ...input,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  expect(result.value.undetermined).toEqual([]);
  return result.value;
}

function amounts(unit: CoverageUnit | undefined): Record<"covered" | "netted" | "uncovered", string> {
  if (unit === undefined) throw new Error("missing unit");
  return {
    covered: unit.covered.amount.toString(),
    netted: unit.netted.amount.toString(),
    uncovered: unit.uncovered.amount.toString(),
  };
}

function onlyUnit(coverage: SchemeCoverage): CoverageUnit {
  const [unit, ...others] = coverage.units;
  if (unit === undefined || others.length > 0) throw new Error(`${String(coverage.units.length)} units`);
  return unit;
}

describe("PY-FGD coverage (golden, cap ₲228,300,000)", () => {
  it("nets debts before applying the cap", () => {
    const unit = onlyUnit(
      evaluate(findScheme("PY-FGD"), {
        positions: [position({ principal: millions("300") })],
        debts: [
          {
            debtId: "loan",
            accountId: "loan-account",
            institution: bankA,
            owners: [{ ownerId: "ana" }],
            amount: millions("50"),
          },
        ],
      }),
    );
    expect(amounts(unit)).toEqual({ covered: "228300000", netted: "50000000", uncovered: "21700000" });
    expect(unit.cap).toEqual({ type: "limited", amount: pyg("228300000") });
  });

  it("converts dollars at the resolution-date rate and reports guaraníes", () => {
    const coverage = evaluate(findScheme("PY-FGD"), { positions: [position({ principal: usd("50000") })] });
    const unit = onlyUnit(coverage);
    expect(amounts(unit)).toEqual({ covered: "228300000", netted: "0", uncovered: "74700000" });
    expect(unit.covered.currency).toBe(PYG);
    expect(coverage.ratesUsed).toEqual([usdPyg]);
  });

  it("covers the deposits and leaves a subordinated bond at the same bank uncovered", () => {
    const unit = onlyUnit(
      evaluate(findScheme("PY-FGD"), {
        positions: [
          position({ principal: millions("200") }),
          position({ principal: usd("20000"), instrumentType: "bank_subordinated_bond" }),
        ],
      }),
    );
    expect(amounts(unit)).toEqual({ covered: "200000000", netted: "0", uncovered: "121200000" });
    expect(unit.uncoveredByReason).toEqual([
      { reason: "instrument_type_not_covered", amount: pyg("121200000") },
    ]);
  });

  it("applies the cap at each bank separately", () => {
    const coverage = evaluate(findScheme("PY-FGD"), {
      positions: [
        position({ principal: millions("150") }),
        position({ principal: millions("150"), institution: bankB }),
      ],
    });
    expect(coverage.units.map(amounts)).toEqual([
      { covered: "150000000", netted: "0", uncovered: "0" },
      { covered: "150000000", netted: "0", uncovered: "0" },
    ]);
  });

  it("doesn't cover a cooperative", () => {
    const unit = onlyUnit(
      evaluate(findScheme("PY-FGD"), {
        positions: [
          position({
            principal: millions("100"),
            institution: { institutionId: "coop", type: "cooperative" },
            instrumentType: "cooperative_deposit",
          }),
        ],
      }),
    );
    expect(amounts(unit)).toEqual({ covered: "0", netted: "0", uncovered: "100000000" });
    expect(unit.uncoveredByReason.map(({ reason }) => reason)).toEqual(["institution_not_member"]);
  });

  it("splits a joint deposit equally and adds each share to the holder's own deposits", () => {
    const coverage = evaluate(findScheme("PY-FGD"), {
      positions: [
        position({ principal: millions("400"), owners: [{ ownerId: "ana" }, { ownerId: "bruno" }] }),
        position({ principal: millions("100") }),
      ],
    });
    expect(coverage.units.map((unit) => [unit.ownerId, amounts(unit)])).toEqual([
      ["ana", { covered: "228300000", netted: "0", uncovered: "71700000" }],
      ["bruno", { covered: "200000000", netted: "0", uncovered: "0" }],
    ]);
  });

  it("covers accrued interest, up to the cap", () => {
    const below = evaluate(findScheme("PY-FGD"), {
      positions: [position({ principal: millions("200"), accruedInterest: millions("8") })],
    });
    expect(amounts(onlyUnit(below))).toEqual({ covered: "208000000", netted: "0", uncovered: "0" });
    const above = evaluate(findScheme("PY-FGD"), {
      positions: [position({ principal: millions("225"), accruedInterest: millions("10") })],
    });
    expect(amounts(onlyUnit(above))).toEqual({ covered: "228300000", netted: "0", uncovered: "6700000" });
  });

  it("covers everything while a full-coverage override is active, and not a day longer", () => {
    const scheme: InsuranceScheme = {
      ...findScheme("PY-FGD"),
      overrides: [
        {
          id: "systemic_risk",
          type: "full_coverage",
          effectiveFrom: isoDate("2026-11-01"),
          effectiveTo: isoDate("2026-12-31"),
          excludedParties: ["controlling_shareholders"],
          source: { note: "Test override" },
        },
      ],
    };
    const positions = [position({ principal: millions("400") })];
    const during = evaluate(scheme, { positions, asOf: isoDate("2026-12-31") });
    expect(amounts(onlyUnit(during))).toEqual({ covered: "400000000", netted: "0", uncovered: "0" });
    expect(during.activeOverrideIds).toEqual(["systemic_risk"]);
    const after = evaluate(scheme, { positions, asOf: isoDate("2027-01-01") });
    expect(amounts(onlyUnit(after))).toEqual({ covered: "228300000", netted: "0", uncovered: "171700000" });
    const shareholder = evaluate(scheme, {
      positions,
      exclusions: [{ ownerId: "ana", institutionId: "bank-a", exclusion: "controlling_shareholders" }],
    });
    expect(amounts(onlyUnit(shareholder)).covered).toBe("228300000");
  });

  it("covers a foreign-trade guarantee deposit in full, outside the cap", () => {
    const guarantee = position({
      principal: millions("300"),
      depositPurpose: "foreign_trade_guarantee",
    });
    const alone = evaluate(findScheme("PY-FGD"), { positions: [guarantee] });
    expect(amounts(onlyUnit(alone))).toEqual({ covered: "300000000", netted: "0", uncovered: "0" });
    const withSavings = evaluate(findScheme("PY-FGD"), {
      positions: [guarantee, position({ principal: millions("300") })],
    });
    expect(amounts(onlyUnit(withSavings)).covered).toBe("528300000");
  });

  it("shows the lower coverage when the law doesn't say which deposit a debt reduces", () => {
    const unit = onlyUnit(
      evaluate(findScheme("PY-FGD"), {
        positions: [
          position({ principal: millions("300"), depositPurpose: "foreign_trade_guarantee" }),
          position({ principal: millions("300") }),
        ],
        debts: [
          {
            debtId: "loan",
            accountId: "loan-account",
            institution: bankA,
            owners: [{ ownerId: "ana" }],
            amount: millions("50"),
          },
        ],
      }),
    );
    expect(amounts(unit)).toEqual({ covered: "478300000", netted: "50000000", uncovered: "71700000" });
    expect(unit.isNettingOrderAssumed).toBe(true);
  });

  it("excludes the bank's managers and directors", () => {
    const unit = onlyUnit(
      evaluate(findScheme("PY-FGD"), {
        positions: [position({ principal: millions("100") })],
        exclusions: [{ ownerId: "ana", institutionId: "bank-a", exclusion: "managers_and_directors" }],
      }),
    );
    expect(amounts(unit).covered).toBe("0");
    expect(unit.uncoveredByReason.map(({ reason }) => reason)).toEqual(["excluded_party"]);
  });

  it("uses the cap in force on the date (₲217,428,600 until 2026-06-30)", () => {
    const positions = [position({ principal: millions("300") })];
    const before = evaluate(findScheme("PY-FGD"), { positions, asOf: isoDate("2026-06-30") });
    expect(amounts(onlyUnit(before)).covered).toBe("217428600");
    const after = evaluate(findScheme("PY-FGD"), { positions, asOf: isoDate("2026-07-01") });
    expect(amounts(onlyUnit(after)).covered).toBe("228300000");
  });
});

describe("PY-BNF coverage (golden, State guarantee)", () => {
  it("covers everything at the guaranteed bank and nothing elsewhere", () => {
    const coverage = evaluate(findScheme("PY-BNF"), {
      positions: [
        position({
          principal: millions("500"),
          institution: {
            institutionId: "guaranteed",
            packKey: "banco_nacional_de_fomento",
            type: "state_owned_bank",
          },
        }),
        position({ principal: millions("10") }),
      ],
    });
    expect(coverage.units.map((unit) => [unit.institutionKey, amounts(unit).covered])).toEqual([
      ["bank-a", "0"],
      ["guaranteed", "500000000"],
    ]);
    expect(coverage.units[1]?.cap).toEqual({ type: "unlimited" });
  });
});

describe("US coverage (golden, values still to be verified)", () => {
  it("US-FDIC gives each ownership category its own cap", () => {
    const coverage = evaluate(findScheme("US-FDIC"), {
      reportingCurrency: USD,
      positions: [
        position({ principal: usd("300000"), ownershipCategory: "single_accounts" }),
        position({
          principal: usd("300000"),
          ownershipCategory: "joint_accounts",
          owners: [{ ownerId: "ana" }, { ownerId: "bruno" }],
        }),
      ],
    });
    expect(coverage.units.map((unit) => [unit.ownerId, unit.ownershipCategory, amounts(unit)])).toEqual([
      ["ana", "joint_accounts", { covered: "150000", netted: "0", uncovered: "0" }],
      ["ana", "single_accounts", { covered: "250000", netted: "0", uncovered: "50000" }],
      ["bruno", "joint_accounts", { covered: "150000", netted: "0", uncovered: "0" }],
    ]);
  });

  it("US-FDIC counts accrued interest toward the cap", () => {
    const unit = onlyUnit(
      evaluate(findScheme("US-FDIC"), {
        reportingCurrency: USD,
        positions: [
          position({
            principal: usd("248000"),
            accruedInterest: usd("3000.55"),
            ownershipCategory: "single_accounts",
          }),
        ],
      }),
    );
    expect(amounts(unit)).toEqual({ covered: "250000", netted: "0", uncovered: "1000.55" });
  });

  it("US-SIPC protects custody at market value, with a lower limit for cash", () => {
    const broker: CoverageInstitution = { institutionId: "broker", type: "broker" };
    const unit = onlyUnit(
      evaluate(findScheme("US-SIPC"), {
        reportingCurrency: USD,
        positions: [
          // Bought for $200,000, worth $150,000: the $50,000 market loss isn't part of any figure.
          position({
            principal: usd("200000"),
            marketValue: usd("150000"),
            institution: broker,
            instrumentType: "stock",
          }),
          position({
            principal: usd("300000"),
            marketValue: usd("300000"),
            institution: broker,
            instrumentType: "cash",
          }),
        ],
      }),
    );
    expect(amounts(unit)).toEqual({ covered: "400000", netted: "0", uncovered: "50000" });
    expect(unit.uncoveredByReason).toEqual([{ reason: "over_sub_cap", amount: usd("50000") }]);
  });
});
