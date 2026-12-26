// SPDX-License-Identifier: AGPL-3.0-only
import { allocateMoney } from "./allocate-money";
import { type CurrencyCode } from "./currency";
import { Decimal } from "./decimal";
import { type DomainError } from "./domain-error";
import { convertWithRates, type ExchangeRate } from "./fx";
import { compareMoney, createMoney, roundMoney, subtractMoney, sumMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";

/** One person's part of a debt. */
export type PersonalDebt = {
  readonly debtId: string;
  readonly amount: Money;
  /** The part past due, in the same currency. */
  readonly overdue: Money;
};

export type PayOffDebtsError = DomainError<"missing_fx_rate" | "netted_exceeds_debts">;

/**
 * Lowers a person's debts at a failed institution by the amount netted against their deposits (ADR-0028 §4).
 * Overdue debt is paid first; within each group, every debt in proportion. What's left keeps the debt's own
 * currency and is rounded to its minor units.
 */
export function payOffDebts(options: {
  readonly debts: readonly PersonalDebt[];
  readonly netted: Money;
  readonly rates: readonly ExchangeRate[];
}): Result<readonly PersonalDebt[], PayOffDebtsError> {
  const { debts, netted, rates } = options;
  const convert = (money: Money, to: CurrencyCode) => convertWithRates(money, to, rates);

  const overdue: Money[] = [];
  const current: Money[] = [];
  for (const debt of debts) {
    const overdueValue = convert(debt.overdue, netted.currency);
    const value = convert(debt.amount, netted.currency);
    if (overdueValue === undefined || value === undefined) return err({ code: "missing_fx_rate" });
    overdue.push(overdueValue);
    current.push(subtractMoney(value, overdueValue));
  }
  const owed = roundMoney(sumMoney([...overdue, ...current], netted.currency));
  if (compareMoney(netted, owed) > 0) return err({ code: "netted_exceeds_debts" });

  const overdueTotal = roundMoney(sumMoney(overdue, netted.currency));
  const forOverdue = compareMoney(netted, overdueTotal) > 0 ? overdueTotal : netted;
  const weightsOf = (amounts: readonly Money[]) => amounts.map(({ amount }) => amount);
  const overduePaid = allocateMoney(forOverdue, weightsOf(overdue));
  const currentPaid = allocateMoney(subtractMoney(netted, forOverdue), weightsOf(current));

  const zero = createMoney("0", netted.currency);
  const lower = (money: Money, paid: Money): Money => {
    const { currency } = money;
    const left = money.amount.minus((convert(paid, currency) ?? createMoney("0", currency)).amount);
    return roundMoney(createMoney(Decimal.max(left, 0), currency));
  };
  return ok(
    debts.map(({ debtId, amount, overdue: overduePart }, index) => {
      const overdueLeft = lower(overduePart, overduePaid[index] ?? zero);
      const currentLeft = lower(subtractMoney(amount, overduePart), currentPaid[index] ?? zero);
      return {
        debtId,
        amount: sumMoney([overdueLeft, currentLeft], amount.currency),
        overdue: overdueLeft,
      };
    }),
  );
}
