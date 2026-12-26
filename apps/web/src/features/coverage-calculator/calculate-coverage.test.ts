// SPDX-License-Identifier: AGPL-3.0-only
import { createExchangeRate, createMoney, parseCurrencyCode, parseIsoDate, type Money } from "@tego/core";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { type InsuranceRules } from "@tego/jurisdictions-schema";
import { beforeAll, describe, expect, it } from "vitest";

import { calculateCoverage, type CalculatorLine } from "./calculate-coverage";

/* The reference cases of ADR-0027 §8 that the calculator can express, with the real packs. */

let rules: InsuranceRules;

function unwrap<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false }): T {
  if (!result.ok) throw new Error("Expected a valid value");
  return result.value;
}
const pyg = unwrap(parseCurrencyCode("PYG"));
const usd = unwrap(parseCurrencyCode("USD"));
const asOf = unwrap(parseIsoDate("2026-12-26"));
const million = (amount: number): Money => createMoney(String(amount * 1_000_000), pyg);
const dollars = (amount: number): Money => createMoney(String(amount), usd);

beforeAll(async () => {
  const packs = unwrap(await loadJurisdictionRegistry({ codes: ["py", "us"] }));
  rules = {
    schemes: packs.flatMap(({ manifest, schemes }) =>
      schemes.map((scheme) => ({
        scheme,
        currency: unwrap(parseCurrencyCode(manifest.currency)),
        rulesHashByEffectiveFrom: new Map<string, string>(),
      })),
    ),
    parameterSeries: packs.flatMap(({ parameterSeries }) => parameterSeries),
  };
});

const bank = (name: string, jurisdiction = "py") => ({
  institutionId: name,
  name,
  type: "bank" as const,
  jurisdiction,
});
let nextId = 0;
const line = (input: Pick<CalculatorLine, "amount"> & Partial<CalculatorLine>): CalculatorLine => ({
  lineId: String((nextId += 1)),
  institution: bank("A"),
  instrumentType: "time_deposit",
  ownerCount: 1,
  debt: undefined,
  ownershipCategory: undefined,
  ...input,
});
const calculate = (lines: readonly CalculatorLine[], rate?: string) =>
  calculateCoverage({
    lines,
    rules,
    asOf,
    rates: rate === undefined ? [] : [createExchangeRate(usd, pyg, rate)],
  });
const amounts = (result: ReturnType<typeof calculate>) =>
  result.totals.map(({ covered, netted, uncovered }) =>
    [covered, netted, uncovered].map(({ amount }) => amount.toFixed()),
  );

describe("Paraguay", () => {
  it("deducts a debt at the same bank before applying the cap", () => {
    const result = calculate([line({ amount: million(300), debt: million(50) })]);
    expect(amounts(result)).toEqual([["228300000", "50000000", "21700000"]]);
    // It isn't confirmed that every debt is deducted, so the other result is given too.
    expect(result.institutions[0]?.units[0]?.ifOnlyOverdueNetted?.uncovered.amount.toFixed()).toBe(
      "71700000",
    );
  });

  it("converts dollars at the given rate", () => {
    expect(amounts(calculate([line({ amount: dollars(50_000) })], "6060"))).toEqual([
      ["228300000", "0", "74700000"],
    ]);
  });

  it("says a rate is missing instead of guessing", () => {
    const result = calculate([line({ lineId: "usd", amount: dollars(50_000) })]);
    expect(result.undetermined).toEqual([{ lineId: "usd", reason: "missing_fx_rate" }]);
  });

  it("covers deposits and leaves out a subordinated bond", () => {
    const result = calculate(
      [
        line({ amount: million(200) }),
        line({ amount: dollars(20_000), instrumentType: "bank_subordinated_bond" }),
      ],
      "6000",
    );
    expect(amounts(result)).toEqual([["200000000", "0", "120000000"]]);
  });

  it("applies the cap at each bank", () => {
    const result = calculate([
      line({ amount: million(150) }),
      line({ amount: million(150), institution: bank("B") }),
    ]);
    expect(amounts(result)).toEqual([["300000000", "0", "0"]]);
    expect(result.institutions).toHaveLength(2);
  });

  it("doesn't cover a cooperative", () => {
    const result = calculate([
      line({
        amount: million(100),
        instrumentType: "cooperative_deposit",
        institution: { ...bank("Coop"), type: "cooperative" },
      }),
    ]);
    expect(amounts(result)).toEqual([["0", "0", "100000000"]]);
    expect(result.institutions[0]?.isMember).toBe(false);
  });

  it("counts only the visitor's part of a shared deposit, together with their own", () => {
    const result = calculate([line({ amount: million(400), ownerCount: 2 }), line({ amount: million(100) })]);
    expect(amounts(result)).toEqual([["228300000", "0", "71700000"]]);
  });

  it("adds up the products and debts of one bank", () => {
    const result = calculate([
      line({ amount: million(150), debt: million(10) }),
      line({ amount: million(150), debt: million(40) }),
    ]);
    expect(amounts(result)).toEqual([["228300000", "50000000", "21700000"]]);
  });
});

describe("United States", () => {
  const usBank = bank("Bank", "us");

  it("applies the cap to each ownership category, and counts the visitor's part of a joint account", () => {
    const result = calculate([
      line({ amount: dollars(300_000), institution: usBank, ownershipCategory: "single_accounts" }),
      line({
        amount: dollars(300_000),
        institution: usBank,
        ownershipCategory: "joint_accounts",
        ownerCount: 2,
      }),
    ]);
    expect(amounts(result)).toEqual([["400000", "0", "50000"]]);
  });

  it("says the ownership category is missing", () => {
    const result = calculate([line({ lineId: "x", amount: dollars(1000), institution: usBank })]);
    expect(result.undetermined).toEqual([{ lineId: "x", reason: "missing_ownership_category" }]);
  });

  it("uses the custody scheme and its cap on cash at a broker", () => {
    const broker = { ...bank("Broker", "us"), type: "broker" as const };
    const result = calculate([
      line({ amount: dollars(300_000), institution: broker, instrumentType: "cash" }),
    ]);
    expect(amounts(result)).toEqual([["250000", "0", "50000"]]);
  });
});
