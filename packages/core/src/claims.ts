// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type SettlementPoint } from "./fixed-income-returns";
import { type IsoDate } from "./iso-date";
import { type PayoutDebtTreatment } from "./ledger-vocabulary";
import { createMoney, sumMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";

/** What reduced a claim: an insurance payment, money recovered in the liquidation, or a move to an acquirer. */
export type ClaimPayment = {
  readonly kind: "insurance_payout" | "claim_recovery" | "transfer_out";
  readonly date: IsoDate;
  readonly amount: Money;
};

/** A loss recognised on an uncovered claim, until it was replaced by another estimate. */
export type ClaimWriteDown = {
  readonly date: IsoDate;
  readonly amount: Money;
  /** `undefined` for the one that counts now. */
  readonly reversedOn: IsoDate | undefined;
};

/** What's left of a person's claims after what they received (ADR-0028 §5). */
export type ClaimBalance = {
  /** Still owed by the insurance. */
  readonly insuredLeft: Money;
  /** Still to claim in the liquidation. */
  readonly claimLeft: Money;
  readonly received: Money;
  /** How much of `claimLeft` the household expects to recover; `undefined` until it says so. */
  readonly expected: Money | undefined;
};

/**
 * What's left of a person's claims. An insurance payment or a transfer above the insured claim lowers the uncovered one;
 * together they can't go below zero. `writeDown` is the loss the household expects on the uncovered claim.
 */
export function calculateClaimBalance(options: {
  readonly insured: Money;
  readonly claim: Money;
  readonly payments: readonly Pick<ClaimPayment, "kind" | "amount">[];
  readonly writeDown: Money | undefined;
}): Result<ClaimBalance, "payment_exceeds_claims"> {
  const { insured, claim, payments, writeDown } = options;
  const { currency } = insured;
  const sumOf = (kind: ClaimPayment["kind"]): Decimal =>
    sumMoney(
      payments.filter((payment) => payment.kind === kind).map(({ amount }) => amount),
      currency,
    ).amount;
  const paid = sumOf("insurance_payout").plus(sumOf("transfer_out"));
  const recovered = sumOf("claim_recovery");
  const aboveInsured = Decimal.max(paid.minus(insured.amount), 0);
  const claimLeft = claim.amount.minus(aboveInsured).minus(recovered);
  if (claimLeft.isNegative() && !claimLeft.isZero()) return err("payment_exceeds_claims");
  return ok({
    insuredLeft: createMoney(Decimal.max(insured.amount.minus(paid), 0), currency),
    claimLeft: createMoney(claimLeft, currency),
    received: createMoney(paid.plus(recovered), currency),
    expected:
      writeDown === undefined
        ? undefined
        : createMoney(Decimal.max(claimLeft.minus(writeDown.amount), 0), currency),
  });
}

/**
 * How the money at a failed institution went on after its settlement, as fractions of what it was worth: what
 * reached the household on each date (debts paid off count), and what was still owed. Until there's an
 * estimate, the uncovered claim keeps its full amount here: no loss is known yet.
 */
export function buildSettlementPoints(options: {
  readonly resolutionDate: IsoDate;
  readonly insured: Money;
  readonly netted: Money;
  readonly claim: Money;
  readonly payments: readonly ClaimPayment[];
  readonly writeDowns: readonly ClaimWriteDown[];
}): readonly SettlementPoint[] {
  const { resolutionDate, insured, netted, claim, payments, writeDowns } = options;
  const { currency } = insured;
  const total = sumMoney([insured, netted, claim], currency).amount;
  if (total.isZero()) return [];
  const dates = [
    resolutionDate,
    ...payments.map(({ date }) => date),
    ...writeDowns.flatMap(({ date, reversedOn }) => (reversedOn === undefined ? [date] : [date, reversedOn])),
  ];
  return [...new Set(dates)].sort().flatMap((date) => {
    const effective = writeDowns.filter(
      (entry) => entry.date <= date && (entry.reversedOn === undefined || entry.reversedOn > date),
    );
    const balance = calculateClaimBalance({
      insured,
      claim,
      payments: payments.filter((payment) => payment.date <= date),
      writeDown:
        effective.length === 0
          ? undefined
          : sumMoney(
              effective.map(({ amount }) => amount),
              currency,
            ),
    });
    if (!balance.ok) return [];
    const { insuredLeft, claimLeft, expected } = balance.value;
    const cash = sumMoney(
      [
        ...(date === resolutionDate ? [netted] : []),
        ...payments.filter((payment) => payment.date === date).map(({ amount }) => amount),
      ],
      currency,
    );
    return [
      {
        date,
        cashFraction: cash.amount.dividedBy(total),
        remainingFraction: insuredLeft.amount.plus((expected ?? claimLeft).amount).dividedBy(total),
      },
    ];
  });
}

/** A step in which the authority pays (ADR-0028 §5). */
export type PayoutStage = {
  readonly cumulativeCeiling: Money;
  readonly maximumBalance: Money | undefined;
  readonly debtTreatment: PayoutDebtTreatment;
};

/** One person's situation at the failed institution. */
export type StageClaimant = {
  /** Everything they had there, before deducting debts. */
  readonly balance: Money;
  /** What they're owed after deducting debts, insured or not. */
  readonly owed: Money;
  readonly hasDebts: boolean;
  /** `undefined` when it can't be worked out. */
  readonly overdueDebt: Money | undefined;
};

/**
 * How much a person should get in each stage, in order: up to its ceiling, less what the earlier ones already
 * gave. Zero when a stage doesn't reach them, and `undefined` when it can't be worked out. Only a guide.
 */
export function calculateStagePayouts(
  stages: readonly PayoutStage[],
  claimant: StageClaimant,
): readonly (Money | undefined)[] {
  const { currency } = claimant.owed;
  const zero = new Decimal(0);
  let given = zero;
  return stages.map((stage) => {
    const entitled = getStageEntitlement(stage, claimant, currency);
    if (entitled === undefined) return undefined;
    const amount = Decimal.max(entitled.minus(given), 0);
    given = given.plus(amount);
    return createMoney(amount, currency);
  });
}

function getStageEntitlement(
  { cumulativeCeiling, maximumBalance, debtTreatment }: PayoutStage,
  { balance, owed, hasDebts, overdueDebt }: StageClaimant,
  currency: CurrencyCode,
): Decimal | undefined {
  if (cumulativeCeiling.currency !== currency) return undefined;
  if (maximumBalance !== undefined) {
    if (maximumBalance.currency !== currency) return undefined;
    if (balance.amount.greaterThan(maximumBalance.amount)) return new Decimal(0);
  }
  if (debtTreatment === "debtors_excluded" && hasDebts) return new Decimal(0);
  let base = owed.amount;
  if (debtTreatment === "overdue_deducted") {
    if (overdueDebt === undefined) return undefined;
    base = Decimal.max(Decimal.min(base, balance.amount.minus(overdueDebt.amount)), 0);
  }
  return Decimal.min(base, cumulativeCeiling.amount);
}
