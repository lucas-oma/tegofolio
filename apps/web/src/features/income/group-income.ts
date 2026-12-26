// SPDX-License-Identifier: AGPL-3.0-only
import {
  addMonths,
  addMoney,
  isZeroMoney,
  sumMoney,
  type CurrencyCode,
  type IsoDate,
  type Money,
} from "@tego/core";

import { listMonthsBetween } from "../fixed-income/group-calendar";

/** Months shown before and after the current one. */
const MONTHS_EACH_WAY = 11;

/** An amount received or expected on a date. */
type DatedIncome = { readonly date: IsoDate; readonly amount: Money };

/** Income in one currency. Currencies are never added up. */
export type CurrencyIncome = {
  readonly currency: CurrencyCode;
  /** The 11 months before the current one, that one, and the 11 after it. */
  readonly months: readonly {
    /** `YYYY-MM`. */
    readonly month: string;
    readonly received: Money;
    readonly expected: Money;
  }[];
  /** Received in those months. */
  readonly recent: Money;
  /** Expected in those months. */
  readonly upcoming: Money;
  /** Every year with income, latest first. */
  readonly years: readonly {
    readonly year: string;
    readonly interest: Money;
    readonly dividends: Money;
    readonly total: Money;
  }[];
};

/** Income by month and year, one result per currency with any. Payments due before `asOf` aren't expected. */
export function groupIncome(input: {
  readonly received: readonly (DatedIncome & { readonly type: "interest" | "dividend" })[];
  readonly expected: readonly DatedIncome[];
  readonly asOf: IsoDate;
}): readonly CurrencyIncome[] {
  const { received, asOf } = input;
  const months = listMonthsBetween(
    addMonths(asOf, -MONTHS_EACH_WAY).slice(0, 7),
    addMonths(asOf, MONTHS_EACH_WAY).slice(0, 7),
  );
  const lastMonth = months.at(-1) ?? "";
  const expected = input.expected.filter(({ date }) => date >= asOf && date.slice(0, 7) <= lastMonth);
  const currencies = [...new Set([...received, ...expected].map(({ amount }) => amount.currency))].sort();
  return currencies.map((currency): CurrencyIncome => {
    const sum = (items: readonly DatedIncome[], period: string): Money =>
      sumMoney(
        items
          .filter(({ date, amount }) => amount.currency === currency && date.startsWith(period))
          .map(({ amount }) => amount),
        currency,
      );
    const byMonth = months.map((month) => ({
      month,
      received: sum(received, month),
      expected: sum(expected, month),
    }));
    const interestItems = received.filter(({ type }) => type === "interest");
    const dividendItems = received.filter(({ type }) => type === "dividend");
    const years = [...new Set(received.map(({ date }) => date.slice(0, 4)))]
      .sort()
      .reverse()
      .map((year) => {
        const interest = sum(interestItems, year);
        const dividends = sum(dividendItems, year);
        return { year, interest, dividends, total: addMoney(interest, dividends) };
      })
      .filter(({ total }) => !isZeroMoney(total));
    return {
      currency,
      months: byMonth,
      recent: sumMoney(
        byMonth.map((month) => month.received),
        currency,
      ),
      upcoming: sumMoney(
        byMonth.map((month) => month.expected),
        currency,
      ),
      years,
    };
  });
}
