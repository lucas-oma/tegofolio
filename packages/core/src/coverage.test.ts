// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { evaluateSchemeCoverage } from "./coverage";
import {
  type CoverageDebt,
  type CoverageInput,
  type CoverageInstitution,
  type CoveragePosition,
  type CoverageUnit,
  type SchemeCoverage,
} from "./coverage-types";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createExchangeRate } from "./fx";
import { type CapRule, type InsuranceScheme, type SchemeVersion } from "./insurance-scheme";
import { InvariantViolationError } from "./invariant-violation-error";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney, type Money } from "./money";

/* Synthetic schemes only: real rules are tested with the jurisdiction packs' golden cases. */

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

const BRL = currency("BRL");
const USD = currency("USD");
const brl = (amount: string): Money => createMoney(amount, BRL);
const fixed = (amount: string): CapRule => ({ type: "fixed", amount: brl(amount) });
const AS_OF = d("2026-06-15");

function schemeWith(rules: Partial<SchemeVersion>, extra: Partial<InsuranceScheme> = {}): InsuranceScheme {
  return {
    id: "XX-TEST",
    jurisdiction: "xx",
    name: "Synthetic scheme",
    law: "None",
    administrator: "None",
    source: { note: "Synthetic" },
    overrides: [],
    versions: [
      {
        effectiveFrom: d("2020-01-01"),
        cap: fixed("250000"),
        scope: "per_person_per_institution",
        aggregation: "sum_all_eligible",
        debtNetting: "all",
        coveredBase: "principal_plus_accrued",
        jointAccounts: { method: "equal_shares" },
        coveredInstrumentTypes: ["time_deposit", "savings_account", "cash"],
        excludedInstrumentTypes: [],
        excludedParties: ["managers_and_directors"],
        fullCoverageExceptions: ["judicial_deposit"],
        payoutCurrency: "scheme_currency",
        resolutionMechanisms: ["cash_payout"],
        memberInstitutionTypes: ["bank"],
        memberOverrides: [],
        sources: {},
        ...rules,
      },
    ],
    ...extra,
  };
}

const bank = (institutionId: string, groupKey?: string): CoverageInstitution => ({
  institutionId,
  type: "bank",
  groupKey,
});

function deposit(
  positionId: string,
  amount: string,
  overrides: Partial<CoveragePosition> = {},
): CoveragePosition {
  return {
    positionId,
    accountId: `account-${positionId}`,
    institution: bank("bank-a"),
    instrumentType: "time_deposit",
    owners: [{ ownerId: "ana" }],
    principal: brl(amount),
    ...overrides,
  };
}

function debt(amount: string, overrides: Partial<CoverageDebt> = {}): CoverageDebt {
  return {
    debtId: "loan",
    accountId: "account-loan",
    institution: bank("bank-a"),
    owners: [{ ownerId: "ana" }],
    amount: brl(amount),
    ...overrides,
  };
}

function inputOf(
  scheme: InsuranceScheme,
  positions: readonly CoveragePosition[],
  extra: Partial<CoverageInput> = {},
): CoverageInput {
  return {
    scheme,
    parameterSeries: [],
    asOf: AS_OF,
    reportingCurrency: BRL,
    positions,
    debts: [],
    exclusions: [],
    payouts: [],
    rates: [],
    ...extra,
  };
}

function evaluate(...args: Parameters<typeof inputOf>): SchemeCoverage {
  const result = evaluateSchemeCoverage(inputOf(...args));
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

const covered = (coverage: SchemeCoverage): string[] =>
  coverage.units.map((unit) => unit.covered.amount.toString());
const totalOf = (units: readonly CoverageUnit[], pick: (unit: CoverageUnit) => Money): Decimal =>
  units.reduce((sum, unit) => sum.plus(pick(unit).amount), new Decimal(0));

describe("limits per person across institutions", () => {
  const scheme = schemeWith({
    globalLimits: [{ id: "four_years", cap: fixed("1000000"), periodMonths: 48 }],
  });
  const fiveBanks = ["a", "b", "c", "d", "e"].map((name) =>
    deposit(name, "250000", { institution: bank(`bank-${name}`) }),
  );

  it("spreads the limit over the person's institutions", () => {
    const coverage = evaluate(scheme, fiveBanks);
    expect(covered(coverage)).toEqual(["200000", "200000", "200000", "200000", "200000"]);
    expect(coverage.units[0]?.uncoveredByReason).toEqual([
      { reason: "over_global_limit", amount: brl("50000") },
    ]);
  });

  it("counts payouts received inside the period only", () => {
    const [first] = fiveBanks;
    if (first === undefined) throw new Error("no deposit");
    const paid = (paidOn: string) => [{ ownerId: "ana", paidOn: d(paidOn), amount: brl("900000") }];
    expect(covered(evaluate(scheme, [first], { payouts: paid("2022-06-16") }))).toEqual(["100000"]);
    expect(covered(evaluate(scheme, [first], { payouts: paid("2022-06-15") }))).toEqual(["250000"]);
    expect(covered(evaluate(scheme, [first], { payouts: paid("2026-06-16") }))).toEqual(["250000"]);
    const other = [{ ownerId: "bruno", paidOn: d("2026-01-01"), amount: brl("900000") }];
    expect(covered(evaluate(scheme, [first], { payouts: other }))).toEqual(["250000"]);
  });

  it("limits a joint account covered as a whole on its own, and ignores an unlimited one", () => {
    const joint = { owners: [{ ownerId: "ana" }, { ownerId: "bruno" }] };
    const rules = { cap: fixed("900"), jointAccounts: { method: "per_account" as const } };
    const limited = schemeWith({
      ...rules,
      globalLimits: [
        { id: "none", cap: { type: "unlimited" }, periodMonths: 12 },
        { id: "global", cap: fixed("500"), periodMonths: 12 },
      ],
    });
    expect(covered(evaluate(limited, [deposit("a", "800", joint), deposit("b", "300")]))).toEqual([
      "500",
      "300",
    ]);
  });

  it("can't tell when a payout has no exchange rate", () => {
    const coverage = evaluate(scheme, [deposit("a", "10")], {
      payouts: [{ ownerId: "ana", paidOn: d("2026-01-01"), amount: createMoney("1", USD) }],
    });
    expect(coverage.units).toEqual([]);
    expect(coverage.undetermined).toEqual([{ positionId: "a", ownerId: "ana", reason: "missing_fx_rate" }]);
  });
});

describe("co-insurance", () => {
  it("applies to the balance before the cap, or to the capped amount", () => {
    const ofBalance = schemeWith({
      cap: fixed("100"),
      coinsurance: { ratio: new Decimal("0.9"), appliesTo: "eligible_balance" },
    });
    const ofCapped = schemeWith({
      cap: fixed("100"),
      coinsurance: { ratio: new Decimal("0.9"), appliesTo: "capped_amount" },
    });
    // min(0.9 × 105, 100) = 94.5; 0.9 × min(105, 100) = 90
    expect(covered(evaluate(ofBalance, [deposit("a", "105")]))).toEqual(["94.5"]);
    expect(covered(evaluate(ofCapped, [deposit("a", "105")]))).toEqual(["90"]);
    expect(covered(evaluate(ofBalance, [deposit("a", "200")]))).toEqual(["100"]);
  });
});

describe("scope and joint accounts", () => {
  const joint = [{ ownerId: "ana" }, { ownerId: "bruno" }];

  it("shares one cap across a group", () => {
    const positions = [
      deposit("a", "200000", { institution: bank("bank-a", "group") }),
      deposit("b", "200000", { institution: bank("bank-b", "group") }),
      deposit("c", "200000", { institution: bank("bank-c") }),
    ];
    const coverage = evaluate(schemeWith({ scope: "per_person_per_group" }), positions);
    expect(coverage.units.map(({ institutionKey }) => institutionKey)).toEqual(["bank-c", "group"]);
    expect(covered(coverage)).toEqual(["200000", "250000"]);
  });

  it("gives each account its own cap", () => {
    const coverage = evaluate(schemeWith({ scope: "per_account" }), [
      deposit("a", "300000"),
      deposit("b", "300000", { owners: joint }),
    ]);
    expect(coverage.units.map(({ ownerId, accountId }) => [ownerId, accountId])).toEqual([
      [null, "account-b"],
      ["ana", "account-a"],
    ]);
    expect(covered(coverage)).toEqual(["250000", "250000"]);
  });

  it("splits by ownership, or gives all to the first holder", () => {
    const owners = [
      { ownerId: "ana", shareFraction: new Decimal("0.7") },
      { ownerId: "bruno", shareFraction: new Decimal("0.3") },
    ];
    const byShare = schemeWith({ jointAccounts: { method: "pro_rata_by_ownership" } });
    expect(covered(evaluate(byShare, [deposit("a", "100", { owners })]))).toEqual(["70", "30"]);
    expect(evaluate(byShare, [deposit("a", "100", { owners: joint })]).undetermined).toEqual([
      { positionId: "a", ownerId: null, reason: "missing_ownership_share" },
    ]);
    const first = evaluate(schemeWith({ jointAccounts: { method: "first_holder" } }), [
      deposit("a", "100", { owners: joint }),
    ]);
    expect(first.units.map(({ ownerId }) => ownerId)).toEqual(["ana"]);
  });

  it("covers a joint account as a whole, with the debts of that same account", () => {
    const scheme = schemeWith({ jointAccounts: { method: "per_account" } });
    const positions = [deposit("a", "300000", { owners: joint }), deposit("b", "300000")];
    expect(covered(evaluate(scheme, positions))).toEqual(["250000", "250000"]);
    const ownDebt = debt("100000", { accountId: "account-a", owners: joint });
    expect(covered(evaluate(scheme, positions, { debts: [ownDebt] }))).toEqual(["200000", "250000"]);
    // A joint loan in another account: the scheme doesn't say where it's netted.
    const loose = evaluate(scheme, positions, { debts: [debt("100000", { owners: joint })] });
    expect(loose.units).toEqual([]);
    expect(loose.undetermined.map(({ reason }) => reason)).toEqual(["unassigned_debt", "unassigned_debt"]);
  });
});

describe("what doesn't count", () => {
  it("leaves accrued interest uncovered when only principal is covered", () => {
    const [unit] = evaluate(schemeWith({ coveredBase: "principal_only" }), [
      deposit("a", "100", { accruedInterest: brl("7") }),
    ]).units;
    expect(unit?.covered).toEqual(brl("100"));
    expect(unit?.uncoveredByReason).toEqual([{ reason: "accrued_interest_not_covered", amount: brl("7") }]);
  });

  it("treats an instrument type the scheme doesn't list as not covered, with its interest", () => {
    const [unit] = evaluate(schemeWith({}), [
      deposit("a", "100", { instrumentType: "crypto", accruedInterest: brl("5") }),
      deposit("b", "50", { instrumentType: "stock", marketValue: brl("60") }),
    ]).units;
    expect(unit?.uncoveredByReason).toEqual([{ reason: "instrument_type_not_covered", amount: brl("165") }]);
  });

  it("ignores debts when the scheme doesn't net them", () => {
    const coverage = evaluate(schemeWith({ debtNetting: "none" }), [deposit("a", "100")], {
      debts: [debt("40")],
    });
    expect(covered(coverage)).toEqual(["100"]);
  });

  it("nets only the overdue part when the scheme says so", () => {
    const scheme = schemeWith({ debtNetting: "overdue", cap: fixed("228") });
    const netted = (debts: readonly CoverageDebt[]) => {
      const [unit] = evaluate(scheme, [deposit("a", "300")], { debts }).units;
      return [unit?.covered, unit?.netted, unit?.uncovered].map((money) => money?.amount.toString());
    };
    expect(netted([debt("50", { overdueAmount: brl("2") })])).toEqual(["228", "2", "70"]);
    // A debt that's up to date isn't deducted.
    expect(netted([debt("50")])).toEqual(["228", "0", "72"]);
  });

  it("rejects an overdue amount larger than the debt", () => {
    expect(() =>
      evaluate(schemeWith({}), [deposit("a", "100")], { debts: [debt("50", { overdueAmount: brl("51") })] }),
    ).toThrow(InvariantViolationError);
  });

  it("nets a debt larger than the deposits without going below zero", () => {
    const [unit] = evaluate(schemeWith({}), [deposit("a", "100")], { debts: [debt("150"), debt("0")] }).units;
    expect([unit?.covered, unit?.netted, unit?.uncovered]).toEqual([brl("0"), brl("100"), brl("0")]);
  });

  it("nets debts against amounts under a sub-cap first", () => {
    const scheme = schemeWith({
      subCaps: [
        { id: "cash", instrumentTypes: ["cash"], cap: fixed("100") },
        { id: "none", instrumentTypes: ["savings_account"], cap: { type: "unlimited" } },
      ],
    });
    const positions = [deposit("a", "150", { instrumentType: "cash" }), deposit("b", "80")];
    const [unit] = evaluate(scheme, positions, { debts: [debt("50")] }).units;
    // 80 − 50 + min(150, 100) = 130; taking it from the cash instead would give 180.
    expect(unit?.covered).toEqual(brl("130"));
    expect(unit?.isNettingOrderAssumed).toBe(true);
  });
});

describe("overrides", () => {
  it("replace the cap for their dates", () => {
    const scheme = schemeWith(
      {},
      {
        overrides: [
          {
            id: "raised",
            type: "cap_override",
            effectiveFrom: d("2026-06-01"),
            cap: fixed("400000"),
            excludedParties: [],
            source: {},
          },
        ],
      },
    );
    expect(covered(evaluate(scheme, [deposit("a", "500000")]))).toEqual(["400000"]);
    expect(covered(evaluate(scheme, [deposit("a", "500000")], { asOf: d("2026-05-31") }))).toEqual([
      "250000",
    ]);
  });
});

describe("what can't be worked out", () => {
  it("reports a position without an exchange rate and marks the rest as partial", () => {
    const coverage = evaluate(schemeWith({}), [
      deposit("a", "100"),
      deposit("b", "1", { principal: createMoney("1", USD) }),
      deposit("c", "100", { owners: [{ ownerId: "bruno" }] }),
    ]);
    expect(coverage.undetermined).toEqual([{ positionId: "b", ownerId: null, reason: "missing_fx_rate" }]);
    expect(coverage.units.map(({ ownerId, isComplete }) => [ownerId, isComplete])).toEqual([
      ["ana", false],
      ["bruno", true],
    ]);
  });

  it("doesn't give a figure when a debt can't be converted", () => {
    const coverage = evaluate(schemeWith({}), [deposit("a", "100")], {
      debts: [debt("0", { amount: createMoney("1", USD) })],
    });
    expect(coverage.units).toEqual([]);
    expect(coverage.undetermined).toEqual([{ positionId: "a", ownerId: "ana", reason: "missing_fx_rate" }]);
  });

  it("asks for owners, market value and ownership category", () => {
    const byCategory = schemeWith({
      scope: "per_person_per_ownership_category",
      ownershipCategories: [{ id: "single", cap: fixed("100") }],
    });
    const reasons = (coverage: SchemeCoverage) => coverage.undetermined.map(({ reason }) => reason);
    expect(reasons(evaluate(byCategory, [deposit("a", "1")]))).toEqual(["missing_ownership_category"]);
    expect(reasons(evaluate(schemeWith({}), [deposit("a", "1", { owners: [] })]))).toEqual(["missing_owner"]);
    expect(reasons(evaluate(schemeWith({ coveredBase: "market_value" }), [deposit("a", "1")]))).toEqual([
      "missing_market_value",
    ]);
  });

  it("fails when the rules or a parameter don't reach the date", () => {
    const early = evaluateSchemeCoverage(inputOf(schemeWith({}), [], { asOf: d("2019-12-31") }));
    expect(early).toMatchObject({ ok: false, error: { code: "missing_scheme_version" } });
    const cap: CapRule = {
      type: "parameter_multiple",
      multiplier: new Decimal(75),
      parameterSeriesId: "wage",
      currency: BRL,
    };
    for (const rules of [
      { cap },
      { subCaps: [{ id: "cash", instrumentTypes: ["cash" as const], cap }] },
      { globalLimits: [{ id: "global", cap, periodMonths: 12 }] },
    ]) {
      const result = evaluateSchemeCoverage(inputOf(schemeWith(rules), [deposit("a", "1")]));
      expect(result).toMatchObject({ ok: false, error: { code: "missing_parameter_value" } });
    }
  });

  it("rejects negative amounts and limits in mixed currencies as bugs", () => {
    expect(() => evaluate(schemeWith({}), [deposit("a", "-1")])).toThrow(InvariantViolationError);
    const mixed = schemeWith({
      subCaps: [
        {
          id: "cash",
          instrumentTypes: ["cash"],
          cap: { type: "fixed", amount: createMoney("1", USD) },
        },
      ],
    });
    expect(() => evaluate(mixed, [deposit("a", "1")])).toThrow(InvariantViolationError);
  });
});

describe("properties", () => {
  const usdBrl = createExchangeRate(USD, BRL, "5.4321");
  const scheme = schemeWith({
    cap: fixed("1000"),
    subCaps: [{ id: "cash", instrumentTypes: ["cash"], cap: fixed("400") }],
    globalLimits: [{ id: "global", cap: fixed("1800"), periodMonths: 12 }],
  });
  const centsArbitrary = fc.nat(200_000).map((cents) => new Decimal(cents).dividedBy(100));
  const ownersArbitrary = fc
    .subarray(["ana", "bruno", "carla"], { minLength: 1 })
    .map((ids) => ids.map((ownerId) => ({ ownerId })));
  const institutionArbitrary = fc.constantFrom(bank("bank-a"), bank("bank-b"), {
    institutionId: "coop",
    type: "cooperative" as const,
  });
  const positionsArbitrary = fc
    .array(
      fc.record({
        amount: centsArbitrary,
        accrued: centsArbitrary,
        currency: fc.constantFrom(BRL, USD),
        institution: institutionArbitrary,
        instrumentType: fc.constantFrom("time_deposit", "cash", "stock"),
        owners: ownersArbitrary,
        isJudicial: fc.boolean(),
      }),
      { maxLength: 7 },
    )
    .map((records) =>
      records.map((record, index): CoveragePosition => ({
        positionId: `p${String(index)}`,
        accountId: `a${String(index)}`,
        institution: record.institution,
        instrumentType: record.instrumentType,
        owners: record.owners,
        principal: createMoney(record.amount, record.currency),
        accruedInterest: createMoney(record.accrued, record.currency),
        depositPurpose: record.isJudicial ? "judicial_deposit" : undefined,
      })),
    );
  const debtsArbitrary = fc.array(
    fc
      .record({ amount: centsArbitrary, owners: ownersArbitrary })
      .map(({ amount, owners }) => debt("0", { amount: createMoney(amount, BRL), owners })),
    { maxLength: 3 },
  );

  it("every unit and position adds up exactly, in whole minor units", () => {
    fc.assert(
      fc.property(positionsArbitrary, debtsArbitrary, (positions, debts) => {
        for (const unit of evaluate(scheme, positions, { debts, rates: [usdBrl] }).units) {
          const sum = unit.covered.amount.plus(unit.netted.amount).plus(unit.uncovered.amount);
          expect(sum.equals(unit.total.amount)).toBe(true);
          expect(unit.total.amount.decimalPlaces()).toBeLessThanOrEqual(2);
          for (const pick of ["total", "covered", "netted", "uncovered"] as const) {
            const parts = unit.positions.reduce(
              (total, part) => total.plus(part[pick].amount),
              new Decimal(0),
            );
            expect(parts.equals(unit[pick].amount)).toBe(true);
            expect(unit.positions.every((part) => !part[pick].amount.isNegative())).toBe(true);
          }
        }
      }),
    );
  });

  it("covered never exceeds the caps, except for deposits covered in full", () => {
    fc.assert(
      fc.property(positionsArbitrary, debtsArbitrary, (positions, debts) => {
        const ordinary = positions.map((position) => ({ ...position, depositPurpose: undefined }));
        const { units } = evaluate(scheme, ordinary, { debts, rates: [usdBrl] });
        for (const unit of units) expect(unit.covered.amount.lessThanOrEqualTo(1000)).toBe(true);
        for (const ownerId of ["ana", "bruno", "carla"]) {
          const owned = units.filter((unit) => unit.ownerId === ownerId);
          expect(totalOf(owned, (unit) => unit.covered).lessThanOrEqualTo(1800)).toBe(true);
        }
      }),
    );
  });

  it("another deposit never lowers coverage, and another debt never raises it", () => {
    // Up to one minor unit per unit can move through rounding.
    const tolerance = new Decimal("0.09");
    fc.assert(
      fc.property(positionsArbitrary, debtsArbitrary, (positions, debts) => {
        const coveredWith = (some: readonly CoveragePosition[], owed: readonly CoverageDebt[]): Decimal =>
          totalOf(evaluate(scheme, some, { debts: owed, rates: [usdBrl] }).units, (unit) => unit.covered);
        const all = coveredWith(positions, debts);
        expect(all.plus(tolerance).greaterThanOrEqualTo(coveredWith(positions.slice(1), debts))).toBe(true);
        expect(all.minus(tolerance).lessThanOrEqualTo(coveredWith(positions, debts.slice(1)))).toBe(true);
      }),
    );
  });

  it("doesn't depend on the order of positions", () => {
    fc.assert(
      fc.property(positionsArbitrary, debtsArbitrary, (positions, debts) => {
        const extra = { debts, rates: [usdBrl] };
        expect(evaluate(scheme, [...positions].reverse(), extra)).toEqual(evaluate(scheme, positions, extra));
      }),
    );
  });
});
