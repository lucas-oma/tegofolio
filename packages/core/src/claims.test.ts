// SPDX-License-Identifier: AGPL-3.0-only
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { NO_HOLIDAYS_CALENDAR } from "./business-day-calendar";
import {
  buildSettlementPoints,
  calculateClaimBalance,
  calculateStagePayouts,
  type ClaimPayment,
  type ClaimWriteDown,
  type StageClaimant,
} from "./claims";
import { parseCurrencyCode, type CurrencyCode } from "./currency";
import { type FixedRateTerms } from "./fixed-income";
import {
  calculateFixedIncomeReturns,
  createFixedIncomeValuation,
  createSettledValuation,
} from "./fixed-income-returns";
import { parseIsoDate, type IsoDate } from "./iso-date";
import { createMoney, type Money } from "./money";
import { createRate } from "./rate";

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
const pyg = (millions: number): Money => createMoney(String(Math.round(millions * 1_000_000)), PYG);
const payout = (millions: number, date = "2026-11-06"): ClaimPayment => ({
  kind: "insurance_payout",
  date: d(date),
  amount: pyg(millions),
});
const recovery = (millions: number, date = "2027-06-01"): ClaimPayment => ({
  kind: "claim_recovery",
  date: d(date),
  amount: pyg(millions),
});

/** ADR-0028 §8: ₲300M less a ₲50M debt, with a ₲228.3M cap. */
const SPLIT = { insured: pyg(228.3), claim: pyg(21.7) };

/** `[insured left, claim left, received, expected]` in millions, or the error. */
function balance(payments: readonly ClaimPayment[], writeDown?: Money) {
  const result = calculateClaimBalance({ ...SPLIT, payments, writeDown });
  if (!result.ok) return result.error;
  const { insuredLeft, claimLeft, received, expected } = result.value;
  return [insuredLeft, claimLeft, received, expected].map((money) =>
    money === undefined ? undefined : money.amount.dividedBy(1_000_000).toNumber(),
  );
}

describe("calculateClaimBalance (ADR-0028 §5)", () => {
  it("lowers the insured claim with each payment, and the other with what's recovered", () => {
    expect(balance([])).toEqual([228.3, 21.7, 0, undefined]);
    expect(balance([payout(121.76)])).toEqual([106.54, 21.7, 121.76, undefined]);
    expect(balance([payout(121.76), recovery(5)])).toEqual([106.54, 16.7, 126.76, undefined]);
  });

  it("takes an insurance payment above the insured claim off the uncovered one, never below zero", () => {
    expect(balance([payout(121.76), payout(118.24)])).toEqual([0, 10, 240, undefined]);
    expect(balance([payout(250)])).toEqual([0, 0, 250, undefined]);
    expect(balance([payout(250.000001)])).toBe("payment_exceeds_claims");
    expect(balance([recovery(21.700001)])).toBe("payment_exceeds_claims");
  });

  it("counts a transfer like an insurance payment (ADR-0028 §8)", () => {
    const transfer: ClaimPayment = { kind: "transfer_out", date: d("2026-12-10"), amount: pyg(128.24) };
    expect(balance([payout(121.76), transfer])).toEqual([0, 0, 250, undefined]);
    expect(balance([payout(121.77), transfer])).toBe("payment_exceeds_claims");
  });

  it("counts what the household expects to recover, which falls as it arrives", () => {
    // Expects 8.7M of the 21.7M.
    const loss = pyg(13);
    expect(balance([], loss)).toEqual([228.3, 21.7, 0, 8.7]);
    expect(balance([recovery(5)], loss)).toEqual([228.3, 16.7, 5, 3.7]);
    expect(balance([recovery(10)], loss)).toEqual([228.3, 11.7, 10, 0]);
  });

  it("always adds up to the settled amount", () => {
    const amounts = fc.array(fc.tuple(fc.boolean(), fc.integer({ min: 1, max: 100 })), { maxLength: 6 });
    fc.assert(
      fc.property(amounts, (rows) => {
        const payments = rows.map(([isPayout, millions]) =>
          isPayout ? payout(millions) : recovery(millions),
        );
        const result = calculateClaimBalance({ ...SPLIT, payments, writeDown: undefined });
        if (!result.ok) return;
        const { insuredLeft, claimLeft, received } = result.value;
        expect(insuredLeft.amount.plus(claimLeft.amount).plus(received.amount).equals(250_000_000)).toBe(
          true,
        );
        expect(insuredLeft.amount.isNegative() || claimLeft.amount.isNegative()).toBe(false);
      }),
    );
  });
});

describe("returns of a settled deposit (ADR-0028 §5)", () => {
  const terms: FixedRateTerms = {
    principal: createMoney("100000000", PYG),
    startDate: d("2026-01-01"),
    maturityDate: d("2028-01-01"),
    rate: createRate("0"),
    couponFrequency: "at_maturity",
    dayCount: "act_365_fixed",
    compounding: "simple",
    businessDayConvention: "none",
    earlyRedemption: { type: "not_allowed" },
  };
  const resolutionDate = d("2026-07-01");
  const frozen = createFixedIncomeValuation({
    terms,
    calendar: NO_HOLIDAYS_CALENDAR,
    expected: [],
    receipts: [],
    frozenOn: resolutionDate,
  });
  const returnsWith = (
    payments: readonly ClaimPayment[],
    writeDowns: readonly ClaimWriteDown[] = [],
    asOf = "2027-01-01",
  ) => {
    const points = buildSettlementPoints({
      resolutionDate,
      insured: pyg(60),
      netted: pyg(20),
      claim: pyg(20),
      payments,
      writeDowns,
    });
    const { value, twr } = calculateFixedIncomeReturns({
      valuations: [createSettledValuation(frozen, points)],
      currency: PYG,
      asOf: d(asOf),
    });
    return [
      value.amount.dividedBy(1_000_000).toNumber(),
      twr.ok ? twr.value.cumulative.toNumber() : undefined,
    ];
  };

  it("don't change by settling or by being paid", () => {
    expect(returnsWith([])).toEqual([80, 0]);
    expect(returnsWith([payout(40, "2026-08-01")])).toEqual([40, 0]);
    expect(returnsWith([payout(60, "2026-08-01"), recovery(20, "2026-12-01")])).toEqual([0, 0]);
  });

  it("fall only with a recognised loss, and come back when the estimate improves", () => {
    const loss = { date: d("2026-09-01"), amount: pyg(16), reversedOn: undefined };
    // 80M left, of which 16M won't come back.
    expect(returnsWith([], [loss])).toEqual([64, -0.2]);
    expect(returnsWith([], [loss], "2026-08-01")).toEqual([80, 0]);
    expect(returnsWith([], [{ ...loss, reversedOn: d("2026-10-01") }])).toEqual([80, 0]);
  });

  it("have nothing to follow when the settled amounts are zero", () => {
    const zero = pyg(0);
    const none = { resolutionDate, insured: zero, netted: zero, claim: zero, payments: [], writeDowns: [] };
    expect(buildSettlementPoints(none)).toEqual([]);
  });
});

describe("calculateStagePayouts (ADR-0028 §5)", () => {
  const person: StageClaimant = {
    balance: pyg(300),
    owed: pyg(250),
    hasDebts: true,
    overdueDebt: pyg(50),
  };
  const stage = (
    ceiling: number,
    debtTreatment: "ignored" | "overdue_deducted" | "debtors_excluded" = "ignored",
    maximumBalance?: Money,
  ) => ({ cumulativeCeiling: pyg(ceiling), debtTreatment, maximumBalance });
  const inMillions = (stages: Parameters<typeof calculateStagePayouts>[0], claimant = person) =>
    calculateStagePayouts(stages, claimant).map((money) => money?.amount.dividedBy(1_000_000).toNumber());

  it("gives each stage what the earlier ones didn't, up to what's owed", () => {
    expect(inMillions([stage(10), stage(121.76), stage(371.76)])).toEqual([10, 111.76, 128.24]);
  });

  it("skips people with debts or too large a balance", () => {
    expect(inMillions([stage(10, "debtors_excluded", pyg(10)), stage(121.76)])).toEqual([0, 121.76]);
    expect(inMillions([stage(10, "ignored", pyg(10)), stage(20)])).toEqual([0, 20]);
    expect(inMillions([stage(10, "debtors_excluded")], { ...person, hasDebts: false })).toEqual([10]);
  });

  it("deducts overdue debts once, and says when they aren't known", () => {
    expect(inMillions([stage(400, "overdue_deducted")])).toEqual([250]);
    expect(inMillions([stage(400, "overdue_deducted")], { ...person, owed: pyg(300) })).toEqual([250]);
    expect(inMillions([stage(400, "overdue_deducted")], { ...person, overdueDebt: undefined })).toEqual([
      undefined,
    ]);
  });

  it("can't compare amounts in another currency", () => {
    const usd = createMoney("1000", currency("USD"));
    expect(inMillions([{ ...stage(10), cumulativeCeiling: usd }, stage(10, "ignored", usd)])).toEqual([
      undefined,
      undefined,
    ]);
  });
});
