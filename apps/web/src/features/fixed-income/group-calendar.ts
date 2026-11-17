// SPDX-License-Identifier: AGPL-3.0-only
import { addMonths, sumMoney, type IsoDate, type Money } from "@tego/core";

import { type CalendarPayment } from "./calendar-repository";

/** Payments of one month, with totals per currency for each kind. */
export type CalendarMonth = {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly payments: readonly CalendarPayment[];
  readonly interestByCurrency: readonly Money[];
  readonly principalByCurrency: readonly Money[];
};

function totalsByCurrency(payments: readonly CalendarPayment[]): Money[] {
  const currencies = [...new Set(payments.map(({ amount }) => amount.currency))].sort();
  return currencies.map((currency) =>
    sumMoney(
      payments.filter(({ amount }) => amount.currency === currency).map(({ amount }) => amount),
      currency,
    ),
  );
}

/**
 * The income calendar (ADR-0024): overdue payments (late, missed or partial, due before `asOf`), then each
 * month from `asOf`'s month through `months − 1` months later that has payments.
 */
export function groupIncomeCalendar(
  payments: readonly CalendarPayment[],
  asOf: IsoDate,
  months = 12,
): { readonly overdue: readonly CalendarPayment[]; readonly months: readonly CalendarMonth[] } {
  const firstMonth = asOf.slice(0, 7);
  const lastMonth = addMonths(asOf, months - 1).slice(0, 7);
  const overdue = payments.filter(
    ({ dueDate, status }) =>
      dueDate < asOf && (status === "late" || status === "missed" || status === "partial"),
  );
  const byMonth = new Map<string, CalendarPayment[]>();
  for (const payment of payments) {
    const month = payment.dueDate.slice(0, 7);
    if (month < firstMonth || month > lastMonth) continue;
    byMonth.set(month, [...(byMonth.get(month) ?? []), payment]);
  }
  return {
    overdue,
    months: [...byMonth].map(([month, inMonth]) => ({
      month,
      payments: inMonth,
      interestByCurrency: totalsByCurrency(inMonth.filter(({ kind }) => kind === "coupon")),
      principalByCurrency: totalsByCurrency(inMonth.filter(({ kind }) => kind === "principal")),
    })),
  };
}

/** One rung of the maturity ladder: principal maturing in a month, per currency. */
export type LadderRung = { readonly month: string; readonly principalByCurrency: readonly Money[] };

/** Principal still to be repaid, by month of maturity from `asOf` on (paid maturities are left out). */
export function groupMaturityLadder(payments: readonly CalendarPayment[], asOf: IsoDate): LadderRung[] {
  const pending = payments.filter(
    ({ kind, status, dueDate }) =>
      kind === "principal" && status !== "paid" && dueDate.slice(0, 7) >= asOf.slice(0, 7),
  );
  const months = [...new Set(pending.map(({ dueDate }) => dueDate.slice(0, 7)))].sort();
  return months.map((month) => ({
    month,
    principalByCurrency: totalsByCurrency(pending.filter(({ dueDate }) => dueDate.startsWith(month))),
  }));
}

/** Every month from `first` to `last` inclusive (`YYYY-MM`), so charts show the gaps between maturities. */
export function listMonthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  let [year = 0, month = 1] = first.split("-").map(Number);
  for (let guard = 0; guard < 1200; guard += 1) {
    const current = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    if (current > last) break;
    months.push(current);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}
