// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateFixedIncomeReturns,
  createFixedIncomeValuation,
  createMoney,
  createSettledValuation,
  isCashflowKind,
  NO_HOLIDAYS_CALENDAR,
  parseCurrencyCode,
  parseIsoDate,
  type CurrencyCode,
  type FixedIncomeReturns,
  type FixedIncomeValuation,
  type IsoDate,
  type SettlementPoint,
  type TenantId,
} from "@tego/core";
import { parseFixedRateTerms, type CalendarReference, type LoadedBusinessDayCalendar } from "@tego/db";

import { calculateDepositValue, type DepositValue } from "./calculate-deposit-value";
import { type CalendarLoader } from "./cashflow-service";
import { type DepositForReturns, type ReturnsRepository } from "./returns-repository";

/** When a deposit's value stopped, for those whose issuer failed, and what happened to it once settled. */
type StoppedDeposits = ReadonlyMap<
  string,
  { readonly resolutionDate: IsoDate; readonly points?: readonly SettlementPoint[] }
>;

/** Returns of a set of deposits in one currency. */
export type CurrencyReturns = FixedIncomeReturns & { readonly currency: CurrencyCode };

/**
 * Valuations for deposits; deposits with invalid stored data are left out (the reconcile job reports
 * them). Calendars are loaded once per reference.
 */
async function toValuations(
  deposits: readonly DepositForReturns[],
  loadCalendar: CalendarLoader,
  frozen: StoppedDeposits,
): Promise<{ readonly deposit: DepositForReturns; readonly valuation: FixedIncomeValuation }[]> {
  const calendars = new Map<string, LoadedBusinessDayCalendar | undefined>();
  const calendarFor = async (reference: CalendarReference | null) => {
    if (reference === null) return undefined;
    const key = `${reference.jurisdictionCode}/${reference.calendarKey}`;
    if (!calendars.has(key)) calendars.set(key, await loadCalendar(reference));
    return calendars.get(key);
  };

  const valuations: { deposit: DepositForReturns; valuation: FixedIncomeValuation }[] = [];
  for (const deposit of deposits) {
    const currency = parseCurrencyCode(deposit.currency);
    if (!currency.ok) continue;
    const parsed = parseFixedRateTerms(deposit.terms, currency.value);
    if (!parsed.ok) continue;
    const calendar = (await calendarFor(parsed.value.calendar))?.calendar ?? NO_HOLIDAYS_CALENDAR;
    const expected = deposit.expected.flatMap((row) => {
      const date = parseIsoDate(row.unadjustedDate);
      return date.ok && isCashflowKind(row.kind)
        ? [
            {
              id: row.id,
              unadjustedDate: date.value,
              amount: createMoney(row.amount, currency.value),
              kind: row.kind,
            },
          ]
        : [];
    });
    const receipts = deposit.receipts.flatMap((row) => {
      const date = parseIsoDate(row.date);
      return date.ok ? [{ cashflowId: row.cashflowId, date: date.value, cash: row.cash, tax: row.tax }] : [];
    });
    const frozenOn = frozen.get(deposit.positionId)?.resolutionDate;
    valuations.push({
      deposit,
      valuation: createFixedIncomeValuation({
        terms: parsed.value.terms,
        calendar,
        expected,
        receipts,
        frozenOn,
      }),
    });
  }
  return valuations;
}

/**
 * XIRR and TWR of the household's deposits valued from their terms, one result per currency (mixing
 * currencies needs historical exchange rates; ADR-0023). Optionally for one account or one position.
 * Balances-only products have no recorded flows and aren't included. A deposit at a failed institution keeps
 * its value from the resolution date; once settled, it follows what was paid or lost (ADR-0028 §5).
 */
export async function calculateReturnsByCurrency(
  input: {
    readonly tenantId: TenantId;
    readonly asOf: IsoDate;
    readonly accountId?: string;
    readonly positionId?: string;
    readonly positionIds?: readonly string[];
  },
  dependencies: {
    readonly returns: ReturnsRepository;
    readonly loadCalendar: CalendarLoader;
    readonly frozen: StoppedDeposits;
  },
): Promise<CurrencyReturns[]> {
  const deposits = await dependencies.returns.listDepositsForReturns(input.tenantId, {
    ...(input.accountId === undefined ? {} : { accountId: input.accountId }),
    ...(input.positionId === undefined ? {} : { positionId: input.positionId }),
    ...(input.positionIds === undefined ? {} : { positionIds: input.positionIds }),
  });
  const valuations = (await toValuations(deposits, dependencies.loadCalendar, dependencies.frozen)).map(
    ({ deposit, valuation }) => {
      const points = dependencies.frozen.get(deposit.positionId)?.points;
      return points === undefined ? valuation : createSettledValuation(valuation, points);
    },
  );
  const currencies = [...new Set(valuations.map(({ terms }) => terms.principal.currency))].sort();
  return currencies.map((currency) => ({
    currency,
    ...calculateFixedIncomeReturns({ valuations, currency, asOf: input.asOf }),
  }));
}

/**
 * What the household's deposits valued from their terms are worth on `asOf`, by position: principal still
 * owed, plus interest earned and not received, including payments that were due and never arrived. Those at a
 * failed institution stop on its resolution date (ADR-0028 §3). Deposits that can't be valued are left out.
 */
export async function calculateDepositValues(
  tenantId: TenantId,
  dependencies: {
    readonly returns: ReturnsRepository;
    readonly loadCalendar: CalendarLoader;
    readonly frozen: StoppedDeposits;
    readonly asOf: IsoDate;
    /** Values what was held on `asOf`, a past day, instead of what is held now. */
    readonly isPast?: boolean;
    /** Only this deposit, even if a settlement closed it. */
    readonly positionId?: string;
  },
): Promise<ReadonlyMap<string, DepositValue>> {
  const { returns, loadCalendar, frozen, asOf, isPast = false, positionId } = dependencies;
  const deposits = await returns.listDepositsForReturns(
    tenantId,
    positionId === undefined ? { openOn: isPast ? asOf : "today" } : { positionId },
  );
  const values = new Map<string, DepositValue>();
  for (const { deposit, valuation } of await toValuations(deposits, loadCalendar, frozen)) {
    const { terms } = valuation;
    const { currency } = terms.principal;
    const resolutionDate = frozen.get(deposit.positionId)?.resolutionDate;
    const valuedOn = resolutionDate !== undefined && resolutionDate < asOf ? resolutionDate : asOf;
    // Without its calendar, a business-day count can't be valued.
    const fromTerms = await calculateDepositValue({
      terms: deposit.terms,
      currency,
      asOf: valuedOn,
      loadCalendar,
    });
    if (fromTerms === undefined) continue;
    // Before it starts, or before its payments are generated, only the terms are known.
    if (asOf < terms.startDate || deposit.expected.length === 0) {
      values.set(deposit.positionId, fromTerms);
      continue;
    }
    const { principal, interest } = valuation.amountsOn(asOf);
    values.set(deposit.positionId, {
      principal: createMoney(principal, currency),
      accruedInterest: createMoney(interest, currency),
    });
  }
  return values;
}
