// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { evaluateAlertRules, type AlertRulesInput } from "./alert-rules";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { createMoney } from "./money";
import { createRate } from "./rate";

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}
const BRL = currency("BRL");
const brl = (amount: string) => createMoney(amount, BRL);

const quiet: AlertRulesInput = {
  units: [],
  isCoverageComplete: true,
  exposure: { institutions: [], subordinated: { total: brl("0"), shareOfNetWorth: createRate("0") } },
  statuses: [],
  correctedStatuses: [],
  missedPayments: [],
  thresholds: { concentration: createRate("0.5"), subordinated: createRate("0.1") },
};
const unit = { institutionKey: "a", ownerId: "ana", accountId: null, ownershipCategory: null };
const exposureOf = (share: string, subordinatedShare = "0") => ({
  institutions: [{ institutionKey: "a", total: brl("50"), shareOfNetWorth: createRate(share) }],
  subordinated: { total: brl("9"), shareOfNetWorth: createRate(subordinatedShare) },
});

describe("evaluateAlertRules", () => {
  it("finds nothing in a household with nothing to flag", () => {
    expect(evaluateAlertRules(quiet).findings).toEqual([]);
  });

  it("says how much is over the cap for each person at each institution", () => {
    const { findings } = evaluateAlertRules({
      ...quiet,
      units: [
        {
          ...unit,
          uncoveredByReason: [
            { reason: "over_cap", amount: brl("20") },
            { reason: "over_sub_cap", amount: brl("5") },
            { reason: "instrument_type_not_covered", amount: brl("100") },
          ],
        },
        { ...unit, ownerId: "bruno", uncoveredByReason: [] },
      ],
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ rule: "over_cap", institutionKey: "a", ownerId: "ana" });
    expect(findings[0]?.amount?.amount.toString()).toBe("25");
  });

  it("flags money at an institution no scheme covers", () => {
    const { findings } = evaluateAlertRules({
      ...quiet,
      units: [{ ...unit, uncoveredByReason: [{ reason: "institution_not_member", amount: brl("7") }] }],
    });
    expect(findings).toMatchObject([{ rule: "no_coverage", institutionKey: "a", ownerId: "ana" }]);
  });

  it("flags shares above their threshold, not at it, and respects a rule switched off", () => {
    const rulesFor = (input: Partial<AlertRulesInput>) =>
      evaluateAlertRules({ ...quiet, ...input }).findings.map(({ rule }) => rule);
    expect(rulesFor({ exposure: exposureOf("0.5", "0.1") })).toEqual([]);
    expect(rulesFor({ exposure: exposureOf("0.51", "0.11") })).toEqual([
      "institution_concentration",
      "subordinated_debt",
    ]);
    expect(
      rulesFor({
        exposure: exposureOf("0.9", "0.9"),
        thresholds: { concentration: undefined, subordinated: undefined },
      }),
    ).toEqual([]);
  });

  it("flags every status but active, once per status event", () => {
    const { findings } = evaluateAlertRules({
      ...quiet,
      statuses: [
        { institutionId: "a", eventId: "e1", status: "intervened" },
        { institutionId: "b", eventId: "e2", status: "active" },
      ],
    });
    expect(findings).toMatchObject([
      { rule: "institution_status", institutionKey: "a", status: "intervened" },
    ]);
    expect(findings[0]?.dedupeKey).toContain("e1");
  });

  it("tells the household when a status it was alerted about is withdrawn", () => {
    const { findings } = evaluateAlertRules({
      ...quiet,
      correctedStatuses: [{ institutionId: "a", eventId: "e1", status: "intervened" }],
    });
    expect(findings).toMatchObject([
      { rule: "institution_status_corrected", institutionKey: "a", status: "intervened" },
    ]);
  });

  it("keeps the alert when the household's own coverage takes the rest, and says how much", () => {
    const uncoveredByReason = [{ reason: "over_cap", amount: brl("20") }] as const;
    const { findings } = evaluateAlertRules({
      ...quiet,
      units: [
        { ...unit, uncoveredByReason, ownCovered: brl("20") },
        { ...unit, ownerId: "bruno", uncoveredByReason, ownCovered: brl("0") },
      ],
    });
    expect(findings.map(({ ownCovered }) => ownCovered)).toEqual([brl("20"), undefined]);
  });

  it("flags each missed payment", () => {
    const { findings } = evaluateAlertRules({
      ...quiet,
      missedPayments: [{ cashflowId: "c1", positionId: "p1", amount: brl("3") }],
    });
    expect(findings).toMatchObject([{ rule: "missed_payment", positionId: "p1" }]);
  });

  it("gives every finding its own key", () => {
    const over = [{ reason: "over_cap", amount: brl("1") }] as const;
    const { findings } = evaluateAlertRules({
      ...quiet,
      units: [
        { ...unit, uncoveredByReason: over },
        { ...unit, ownerId: "bruno", uncoveredByReason: over },
        { ...unit, ownershipCategory: "joint", uncoveredByReason: over },
        { ...unit, ownerId: null, accountId: "x", uncoveredByReason: over },
      ],
    });
    expect(new Set(findings.map(({ dedupeKey }) => dedupeKey)).size).toBe(4);
  });

  it("names the rules it couldn't check, so their alerts aren't taken as solved", () => {
    expect(evaluateAlertRules(quiet).uncheckedRules).toEqual([]);
    expect(
      evaluateAlertRules({ ...quiet, isCoverageComplete: false, exposure: undefined }).uncheckedRules,
    ).toEqual(["over_cap", "no_coverage", "institution_concentration", "subordinated_debt"]);
  });
});
