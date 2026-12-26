// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { createExchangeRate } from "./fx";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney, type Money } from "./money";
import {
  buildOwnScheme,
  evaluateOwnCoverage,
  type OwnCoverage,
  type OwnCoverageTerms,
  type UncoveredPart,
} from "./own-coverage";

/* All own-coverage figures are made up. Amounts are in millions unless noted (ADR-0030 §6). */

function currency(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}
function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}
const PYG = currency("PYG");
const USD = currency("USD");
const AS_OF = d("2026-12-26");
const pyg = (millions: number): Money => createMoney(String(Math.round(millions * 1_000_000)), PYG);

function coverage(
  terms: Partial<OwnCoverageTerms> = {},
  where: { institutions?: string[]; accounts?: string[]; id?: string } = { institutions: ["bank-a"] },
): OwnCoverage {
  const money = terms.currency ?? PYG;
  return {
    scheme: buildOwnScheme(where.id ?? "own", {
      name: "Private policy",
      guarantorName: undefined,
      currency: money,
      cap: undefined,
      coveredRatio: new Decimal(1),
      scope: "per_person_per_institution",
      coversInterest: true,
      instrumentTypes: ["time_deposit", "savings_account"],
      effectiveFrom: d("2026-01-01"),
      effectiveTo: undefined,
      source: {},
      ...terms,
    }),
    currency: money,
    institutionIds: new Set(where.institutions),
    accountIds: new Set(where.accounts),
  };
}

function part(partId: string, amount: Money, extra: Partial<UncoveredPart> = {}): UncoveredPart {
  return {
    partId,
    accountId: `account-${partId}`,
    institution: { institutionId: "bank-a", type: "bank" },
    instrumentType: "time_deposit",
    owners: [{ ownerId: "ana" }],
    amount,
    accruedInterest: createMoney("0", amount.currency),
    ...extra,
  };
}

const evaluate = (
  coverages: readonly OwnCoverage[],
  parts: readonly UncoveredPart[],
  extra: Partial<Parameters<typeof evaluateOwnCoverage>[0]> = {},
) => evaluateOwnCoverage({ coverages, parts, asOf: AS_OF, rates: [], ...extra });

/** `[covered by each coverage…, uncovered]` per part, in whole currency units. */
const amounts = (...args: Parameters<typeof evaluate>) =>
  evaluate(...args).parts.map(({ covered, uncovered }) =>
    [...covered.map(({ amount }) => amount), uncovered].map(({ amount }) => amount.toNumber()),
  );

/** What official coverage leaves of ₲300M under a ₲228.3M cap. */
const LEFT = part("deposit", pyg(71.7));

describe("evaluateOwnCoverage (ADR-0030)", () => {
  it("covers what official coverage leaves out, up to its limit", () => {
    expect(amounts([], [LEFT])).toEqual([[71_700_000]]);
    expect(amounts([coverage({ cap: pyg(50) })], [LEFT])).toEqual([[50_000_000, 21_700_000]]);
    expect(amounts([coverage({ cap: pyg(100) })], [LEFT])).toEqual([[71_700_000, 0]]);
    expect(amounts([coverage()], [LEFT])).toEqual([[71_700_000, 0]]);
    const half = coverage({ cap: pyg(100), coveredRatio: new Decimal("0.5") });
    expect(amounts([half], [LEFT])).toEqual([[35_850_000, 35_850_000]]);
    // No official scheme known: the whole amount is left out.
    expect(amounts([coverage({ cap: pyg(50) })], [part("all", pyg(300))])).toEqual([
      [50_000_000, 250_000_000],
    ]);
  });

  it("applies only where it's assigned, and only to its products", () => {
    const other = part("other", pyg(30), { institution: { institutionId: "bank-b", type: "cooperative" } });
    const bond = part("bond", pyg(20), { instrumentType: "bank_subordinated_bond" });
    const byAccount = coverage({ cap: pyg(50) }, { accounts: ["account-other"] });
    expect(amounts([byAccount], [LEFT, other])).toEqual([[71_700_000], [30_000_000, 0]]);
    expect(amounts([coverage()], [bond, other])).toEqual([[20_000_000], [30_000_000]]);
  });

  it("limits each person at each institution, or each account", () => {
    const parts = [
      part("a", pyg(40)),
      part("b", pyg(60)),
      part("c", pyg(40), { accountId: "account-b", owners: [{ ownerId: "beto" }] }),
    ];
    // Ana shares one limit between two accounts; Beto has his own.
    expect(amounts([coverage({ cap: pyg(50) })], parts)).toEqual([
      [20_000_000, 20_000_000],
      [30_000_000, 30_000_000],
      [40_000_000, 0],
    ]);
    // By account, Ana and Beto share the limit of the account they have in common.
    expect(amounts([coverage({ cap: pyg(50), scope: "per_account" })], parts)).toEqual([
      [40_000_000, 0],
      [30_000_000, 30_000_000],
      [20_000_000, 20_000_000],
    ]);
    // One account can hold deposits of several banks, under a single limit.
    const first = part("d", pyg(40), { accountId: "broker" });
    const second = part("e", pyg(60), {
      accountId: "broker",
      institution: { institutionId: "bank-b", type: "bank" },
    });
    expect(
      amounts([coverage({ cap: pyg(50), scope: "per_account" }, { accounts: ["broker"] })], [first, second]),
    ).toEqual([
      [20_000_000, 20_000_000],
      [30_000_000, 30_000_000],
    ]);
  });

  it("splits a joint account that official coverage takes as a whole", () => {
    const joint = part("joint", pyg(120), { owners: [{ ownerId: "ana" }, { ownerId: "beto" }] });
    expect(amounts([coverage({ cap: pyg(50) })], [joint])).toEqual([[100_000_000, 20_000_000]]);
    // Two halves of 1.5 round to 2 each; together they still can't exceed 3.
    const tiny = part("tiny", createMoney("3", PYG), { owners: joint.owners });
    expect(amounts([coverage()], [tiny])).toEqual([[3, 0]]);
  });

  it("applies several in order, each on what the previous one left", () => {
    const first = coverage({ cap: pyg(50) }, { institutions: ["bank-a"], id: "first" });
    const second = coverage({ cap: pyg(50) }, { institutions: ["bank-a"], id: "second" });
    expect(evaluate([first, second], [LEFT]).parts[0]?.covered).toEqual([
      { schemeId: "first", amount: pyg(50) },
      { schemeId: "second", amount: pyg(21.7) },
    ]);
    expect(amounts([coverage(), second], [LEFT])).toEqual([[71_700_000, 0]]);
  });

  it("leaves out interest when it isn't covered, without overstating", () => {
    const withInterest = part("deposit", pyg(71.7), { accruedInterest: pyg(10) });
    expect(amounts([coverage({ coversInterest: false })], [withInterest])).toEqual([
      [61_700_000, 10_000_000],
    ]);
    expect(amounts([coverage()], [withInterest])).toEqual([[71_700_000, 0]]);
    const onlyInterest = part("deposit", pyg(5), { accruedInterest: pyg(10) });
    expect(amounts([coverage({ coversInterest: false })], [onlyInterest])).toEqual([[5_000_000]]);
  });

  it("counts only while it's in force", () => {
    const dated = coverage({ effectiveFrom: d("2026-06-01"), effectiveTo: d("2026-12-26") });
    expect(amounts([dated], [LEFT])).toEqual([[71_700_000, 0]]);
    expect(amounts([dated], [LEFT], { asOf: d("2026-12-27") })).toEqual([[71_700_000]]);
    expect(amounts([dated], [LEFT], { asOf: d("2026-05-31") })).toEqual([[71_700_000]]);
  });

  it("converts a limit in another currency, and says when there's no rate", () => {
    const dollars = coverage({ currency: USD, cap: createMoney("1000", USD) });
    const rates = [createExchangeRate(USD, PYG, "7300")];
    const converted = evaluate([dollars], [LEFT], { rates });
    expect(converted.parts[0]?.covered[0]?.amount.amount.minus(7_300_000).abs().lessThan(100)).toBe(true);
    expect(converted.ratesUsed).toEqual(rates);
    expect(amounts([coverage({ currency: USD })], [LEFT], { rates })).toEqual([[71_700_000, 0]]);

    const unknown = evaluate([dollars], [LEFT]);
    expect(unknown.parts).toEqual([{ partId: "deposit", covered: [], uncovered: pyg(71.7) }]);
    expect(unknown.undetermined).toEqual([{ partId: "deposit", schemeId: "own", reason: "missing_fx_rate" }]);
  });

  it("needs its limit in its own currency", () => {
    expect(() => coverage({ cap: createMoney("1", USD) })).toThrow(RangeError);
  });

  it("never covers more than what was left, and always adds up", () => {
    const amount = fc.integer({ min: 0, max: 500_000_000 });
    const parts = fc.array(fc.tuple(amount, amount, fc.constantFrom("ana", "beto")), { maxLength: 5 });
    const terms = fc.record({
      cap: fc.option(fc.integer({ min: 1, max: 300_000_000 })),
      percent: fc.integer({ min: 1, max: 100 }),
      coversInterest: fc.boolean(),
      isPerAccount: fc.boolean(),
    });
    fc.assert(
      fc.property(parts, fc.array(terms, { maxLength: 3 }), (rows, own) => {
        const input = rows.map(([left, interest, ownerId], index) =>
          part(`p${String(index)}`, createMoney(String(left), PYG), {
            accruedInterest: createMoney(String(interest), PYG),
            owners: [{ ownerId }],
          }),
        );
        const coverages = own.map(({ cap, percent, coversInterest, isPerAccount }, index) =>
          coverage(
            {
              cap: cap === null ? undefined : createMoney(String(cap), PYG),
              coveredRatio: new Decimal(percent).dividedBy(100),
              coversInterest,
              scope: isPerAccount ? "per_account" : "per_person_per_institution",
            },
            { institutions: ["bank-a"], id: `own-${String(index)}` },
          ),
        );
        evaluate(coverages, input).parts.forEach(({ covered, uncovered }, index) => {
          const total = Decimal.sum(uncovered.amount, ...covered.map((line) => line.amount.amount));
          expect(total.equals(input[index]?.amount.amount ?? -1)).toBe(true);
          expect(uncovered.amount.isNegative() && !uncovered.amount.isZero()).toBe(false);
        });
      }),
    );
  });
});
