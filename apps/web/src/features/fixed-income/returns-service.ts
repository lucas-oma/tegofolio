// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateFixedIncomeReturns,
  createFixedIncomeValuation,
  createMoney,
  NO_HOLIDAYS_CALENDAR,
  parseCurrencyCode,
  parseIsoDate,
  type CurrencyCode,
  type FixedIncomeReturns,
  type FixedIncomeValuation,
  type IsoDate,
  type TenantId,
} from "@tego/core";
import { parseFixedRateTerms, type CalendarReference, type LoadedBusinessDayCalendar } from "@tego/db";

import { type CalendarLoader } from "./cashflow-service";
import { type DepositForReturns, type ReturnsRepository } from "./returns-repository";

/** Returns of a set of deposits in one currency. */
export type CurrencyReturns = FixedIncomeReturns & { readonly currency: CurrencyCode };

/**
 * Valuations for deposits; deposits with invalid stored data are left out (the reconcile job reports
 * them). Calendars are loaded once per reference.
 */
async function toValuations(
  deposits: readonly DepositForReturns[],
  loadCalendar: CalendarLoader,
): Promise<FixedIncomeValuation[]> {
  const calendars = new Map<string, LoadedBusinessDayCalendar | undefined>();
  const calendarFor = async (reference: CalendarReference | null) => {
    if (reference === null) return undefined;
    const key = `${reference.jurisdictionCode}/${reference.calendarKey}`;
    if (!calendars.has(key)) calendars.set(key, await loadCalendar(reference));
    return calendars.get(key);
  };

  const valuations: FixedIncomeValuation[] = [];
  for (const deposit of deposits) {
    const currency = parseCurrencyCode(deposit.currency);
    if (!currency.ok) continue;
    const parsed = parseFixedRateTerms(deposit.terms, currency.value);
    if (!parsed.ok) continue;
    const calendar = (await calendarFor(parsed.value.calendar))?.calendar ?? NO_HOLIDAYS_CALENDAR;
    const expected = deposit.expected.flatMap((row) => {
      const date = parseIsoDate(row.unadjustedDate);
      return date.ok
        ? [{ id: row.id, unadjustedDate: date.value, amount: createMoney(row.amount, currency.value) }]
        : [];
    });
    const receipts = deposit.receipts.flatMap((row) => {
      const date = parseIsoDate(row.date);
      return date.ok ? [{ cashflowId: row.cashflowId, date: date.value, cash: row.cash, tax: row.tax }] : [];
    });
    valuations.push(createFixedIncomeValuation({ terms: parsed.value.terms, calendar, expected, receipts }));
  }
  return valuations;
}

/**
 * XIRR and TWR of the household's deposits valued from their terms, one result per currency (mixing
 * currencies needs historical exchange rates; ADR-0023). Optionally for one account or one position.
 * Balances-only products have no recorded flows and aren't included.
 */
export async function calculateReturnsByCurrency(
  input: {
    readonly tenantId: TenantId;
    readonly asOf: IsoDate;
    readonly accountId?: string;
    readonly positionId?: string;
    readonly positionIds?: readonly string[];
  },
  dependencies: { readonly returns: ReturnsRepository; readonly loadCalendar: CalendarLoader },
): Promise<CurrencyReturns[]> {
  const deposits = await dependencies.returns.listDepositsForReturns(input.tenantId, {
    ...(input.accountId === undefined ? {} : { accountId: input.accountId }),
    ...(input.positionId === undefined ? {} : { positionId: input.positionId }),
    ...(input.positionIds === undefined ? {} : { positionIds: input.positionIds }),
  });
  const valuations = await toValuations(deposits, dependencies.loadCalendar);
  const currencies = [...new Set(valuations.map(({ terms }) => terms.principal.currency))].sort();
  return currencies.map((currency) => ({
    currency,
    ...calculateFixedIncomeReturns({ valuations, currency, asOf: input.asOf }),
  }));
}
