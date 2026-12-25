// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { type CoverageAmounts } from "./coverage-types";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney } from "./money";
import { simulateFailure, type FailureRules } from "./simulate-failure";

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
const brl = (amount: string) => createMoney(amount, BRL);
const unit = (covered: string, netted: string, uncovered: string): CoverageAmounts => ({
  total: brl(String(Number(covered) + Number(netted) + Number(uncovered))),
  covered: brl(covered),
  netted: brl(netted),
  uncovered: brl(uncovered),
});
const rules: FailureRules = {
  payoutCurrency: "scheme_currency",
  payoutDeadlineDays: 15,
  payoutDeadlineExtensionDays: 15,
  payoutOrdering: "linear_increment",
  resolutionMechanisms: ["transfer_to_acquirer", "cash_payout"],
};
const simulate = (units: readonly CoverageAmounts[], failureRules: FailureRules | undefined = rules) =>
  simulateFailure({ units, currency: BRL, rules: failureRules, resolutionDate: d("2026-12-24") });

describe("simulateFailure (ADR-0027 §5)", () => {
  it("adds up what the insurance pays, what pays off debts and what becomes a claim", () => {
    const outcome = simulate([unit("100", "20", "30"), unit("50", "0", "0")]);
    expect([outcome.insured, outcome.netted, outcome.claim].map(({ amount }) => amount.toString())).toEqual([
      "150",
      "20",
      "30",
    ]);
  });

  it("counts the deadline and its extension in calendar days from the resolution date", () => {
    expect(simulate([unit("100", "0", "0")]).insurance).toEqual({
      deadline: "2027-01-08",
      extendedDeadline: "2027-01-23",
      currency: "scheme_currency",
      ordering: "linear_increment",
      mechanisms: ["transfer_to_acquirer", "cash_payout"],
    });
  });

  it("gives no date the scheme doesn't set", () => {
    const { payoutDeadlineExtensionDays: _extension, ...withoutExtension } = rules;
    expect(simulate([unit("1", "0", "0")], withoutExtension).insurance).toMatchObject({
      deadline: "2027-01-08",
      extendedDeadline: undefined,
    });
    // An extension means nothing without a deadline to extend.
    const withoutDeadline = { ...rules, payoutDeadlineDays: undefined };
    expect(simulate([unit("1", "0", "0")], withoutDeadline).insurance).toMatchObject({
      deadline: undefined,
      extendedDeadline: undefined,
    });
  });

  it("promises no insurance when nothing is covered or no scheme applies", () => {
    expect(simulate([unit("0", "0", "30")]).insurance).toBeUndefined();
    const outsideAnyScheme = simulateFailure({
      units: [unit("0", "0", "30")],
      currency: BRL,
      rules: undefined,
      resolutionDate: d("2026-12-24"),
    });
    expect(outsideAnyScheme.insurance).toBeUndefined();
    expect(outsideAnyScheme.claim.amount.toString()).toBe("30");
  });
});
