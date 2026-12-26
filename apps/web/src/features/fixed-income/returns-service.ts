// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateConvertedFixedIncomeReturns,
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

import { type FxRateRepository } from "../fx/fx-rate-repository";
import { loadRateFinder } from "../fx/load-rate-finder";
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

type ReturnsInput = {
  readonly tenantId: TenantId;
  readonly asOf: IsoDate;
  readonly accountId?: string;
  readonly positionId?: string;
  readonly positionIds?: readonly string[];
};

export type ReturnsDependencies = {
  readonly returns: ReturnsRepository;
  readonly loadCalendar: CalendarLoader;
  readonly frozen: StoppedDeposits;
};

/** Valuations of the household's deposits, following what a settled failure did to them. */
export async function loadDepositValuations(
  input: ReturnsInput,
  dependencies: ReturnsDependencies,
): Promise<readonly { readonly positionId: string; readonly valuation: FixedIncomeValuation }[]> {
  const deposits = await dependencies.returns.listDepositsForReturns(input.tenantId, {
    ...(input.accountId === undefined ? {} : { accountId: input.accountId }),
    ...(input.positionId === undefined ? {} : { positionId: input.positionId }),
    ...(input.positionIds === undefined ? {} : { positionIds: input.positionIds }),
  });
  return (await toValuations(deposits, dependencies.loadCalendar, dependencies.frozen)).map(
    ({ deposit, valuation }) => {
      const { positionId } = deposit;
      const points = dependencies.frozen.get(positionId)?.points;
      return {
        positionId,
        valuation: points === undefined ? valuation : createSettledValuation(valuation, points),
      };
    },
  );
}

const loadValuations = async (
  input: ReturnsInput,
  dependencies: ReturnsDependencies,
): Promise<readonly FixedIncomeValuation[]> =>
  (await loadDepositValuations(input, dependencies)).map(({ valuation }) => valuation);

/**
 * XIRR and TWR of the household's deposits valued from their terms, one result per currency (ADR-0023).
 * Optionally for one account or one position. Balances-only products have no recorded flows and aren't
 * included. A deposit at a failed institution keeps its value from the resolution date; once settled, it
 * follows what was paid or lost (ADR-0028 §5).
 */
export async function calculateReturnsByCurrency(
  input: ReturnsInput,
  dependencies: ReturnsDependencies,
): Promise<CurrencyReturns[]> {
  const valuations = await loadValuations(input, dependencies);
  const currencies = [...new Set(valuations.map(({ terms }) => terms.principal.currency))].sort();
  return currencies.map((currency) => ({
    currency,
    ...calculateFixedIncomeReturns({ valuations, currency, asOf: input.asOf }),
  }));
}

/** Returns in the household's currency; without `returns`, an exchange rate is missing. */
export type ConvertedReturns = {
  readonly currency: CurrencyCode;
  readonly returns: FixedIncomeReturns | undefined;
};

/**
 * The same deposits together in the household's currency, exchange-rate effect included (ADR-0037 §4).
 * `undefined` when all of them are in that currency already: there's nothing to add.
 */
export async function calculateReturnsInBaseCurrency(
  input: ReturnsInput,
  dependencies: ReturnsDependencies & {
    readonly fxRates: FxRateRepository;
    readonly baseCurrency: CurrencyCode;
  },
): Promise<ConvertedReturns | undefined> {
  const { baseCurrency } = dependencies;
  const valuations = await loadValuations(input, dependencies);
  const currencies = valuations.map(({ terms }) => terms.principal.currency);
  const [from] = valuations.map(({ terms }) => terms.startDate).sort();
  if (from === undefined || currencies.every((currency) => currency === baseCurrency)) return undefined;
  const rateOn = await loadRateFinder(dependencies.fxRates, input.tenantId, {
    to: baseCurrency,
    currencies,
    from,
    until: input.asOf,
  });
  const converted = calculateConvertedFixedIncomeReturns({
    valuations,
    currency: baseCurrency,
    asOf: input.asOf,
    rateOn,
  });
  return { currency: baseCurrency, returns: converted.ok ? converted.value : undefined };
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
