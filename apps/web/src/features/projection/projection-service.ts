// SPDX-License-Identifier: AGPL-3.0-only
import {
  convertMoney,
  createMoney,
  createRate,
  Decimal,
  isPhysicalAsset,
  isRateForPair,
  planScheduledMoney,
  type CurrencyCode,
  type ExchangeRate,
  type IsoDate,
  type Money,
  type Rate,
  type ScheduledHolding,
} from "@tego/core";
import { findPriceIndexOn, loadPriceIndex } from "@tego/jurisdictions-loader/price-index";

import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import { calculateHouseholdFractionByAccount } from "../accounts/owner-service";
import { type CalendarRepository } from "../fixed-income/calendar-repository";
import { loadDepositValuations } from "../fixed-income/returns-service";
import { getHouseholdCoverage, type CoverageDependencies } from "../insurance-coverage/coverage-service";
import { listNetWorthItems } from "../insurance-coverage/frozen-money";
import { getNetWorth } from "../net-worth/net-worth-service";
import { isPaymentPaused } from "../resolutions/resolution-repository";
import { PROJECTION_YEARS, type ProjectionData } from "./projection-data";

const MAX_MONTHS = Math.max(...PROJECTION_YEARS) * 12;

/** Decimals sent to the browser: far below a cent, and much shorter than exact ones. */
const SENT_DECIMALS = 8;

export type ProjectionStart =
  | { readonly status: "empty" }
  | { readonly status: "missing_fx_rate"; readonly currencies: readonly string[] }
  | {
      readonly status: "ready";
      readonly data: ProjectionData;
      /** Products not counted because their value isn't known. */
      readonly leftOut: readonly string[];
    };

/**
 * What a projection starts from (ADR-0041 §2): the same values, parts and exchange rates as today's net worth,
 * and what the household's deposits will pay. The person's assumptions are applied in their browser.
 */
export async function getProjectionStart(
  context: TenantContext,
  dependencies: CoverageDependencies & {
    readonly calendar: CalendarRepository;
    readonly baseCurrency: CurrencyCode;
  },
): Promise<ProjectionStart> {
  const { tenantId } = context;
  const { asOf, baseCurrency } = dependencies;
  const evaluated = await getHouseholdCoverage(context, dependencies);
  if (!evaluated.ok) return { status: "empty" };
  const coverage = evaluated.value;
  const leftOut = coverage.undetermined.flatMap(({ positionId, reason }) => {
    const name = coverage.positions.get(positionId)?.instrument.name;
    return reason === "missing_value" && name !== undefined ? [name] : [];
  });
  const items = listNetWorthItems(coverage);
  if (items.length === 0 && leftOut.length === 0) return { status: "empty" };
  const netWorth = await getNetWorth(context, coverage, dependencies);
  if (!netWorth.ok) {
    const currencies = netWorth.error.details?.["currencies"];
    return {
      status: "missing_fx_rate",
      currencies: Array.isArray(currencies) ? currencies.map(String) : [],
    };
  }

  const [payments, owners, valuations] = await Promise.all([
    dependencies.calendar.listPayments(tenantId),
    dependencies.owners.listAccountOwners(tenantId),
    loadDepositValuations({ tenantId, asOf }, { ...dependencies, frozen: coverage.stopped }),
  ]);
  const fractions = calculateHouseholdFractionByAccount(owners);
  const valuationById = new Map(valuations.map(({ positionId, valuation }) => [positionId, valuation]));
  const paymentsById = groupBy(
    payments.filter(
      (payment) => payment.status === "expected" && !isPaymentPaused(coverage.stopped, payment),
    ),
    ({ positionId }) => positionId,
  );
  const toBase = createBaseConverter(baseCurrency, netWorth.value.ratesUsed);

  let growing = new Decimal(0);
  let property = new Decimal(0);
  let fixed = new Decimal(0);
  const scheduled: ScheduledHolding[] = [];
  for (const { value, isDebt, holding } of items) {
    const amount = toBase(value);
    // Debts, claims and money at a failed institution: when they'll be paid isn't known.
    if (
      isDebt ||
      holding === undefined ||
      holding.instrumentType === "claim" ||
      coverage.frozen.has(holding.positionId)
    ) {
      fixed = isDebt ? fixed.minus(amount) : fixed.plus(amount);
      continue;
    }
    if (isPhysicalAsset(holding.instrumentType)) {
      property = property.plus(amount);
      continue;
    }
    const position = coverage.positions.get(holding.positionId);
    if (position?.instrument.valuationMode !== "accrual") {
      growing = growing.plus(amount);
      continue;
    }
    const valuation = valuationById.get(holding.positionId);
    const ahead = (paymentsById.get(holding.positionId) ?? []).filter(({ dueDate }) => dueDate > asOf);
    // Only late payments are left, or its payments aren't generated yet: there's no date to count on.
    if (valuation === undefined || ahead.length === 0) {
      fixed = fixed.plus(amount);
      continue;
    }
    const fraction = fractions.get(position.accountId) ?? new Decimal(1);
    const { currency } = value;
    const toPart = (whole: Decimal) => toBase(createMoney(whole.times(fraction), currency));
    scheduled.push({
      // Before it starts, net worth already counts its principal.
      valueOn: (date) =>
        date < valuation.terms.startDate || date === asOf ? amount : toPart(valuation.valueOn(date)),
      payments: ahead.map(({ dueDate, unadjustedDate, amount: due }) => ({
        // Some are paid a few days before they're earned.
        date: dueDate > unadjustedDate ? dueDate : unadjustedDate,
        amount: toPart(due.amount),
      })),
    });
  }

  const toSent = (amount: Decimal) => amount.toDecimalPlaces(SENT_DECIMALS).toFixed();
  return {
    status: "ready",
    leftOut,
    data: {
      currency: baseCurrency,
      growing: toSent(growing),
      property: toSent(property),
      fixed: toSent(fixed),
      months: planScheduledMoney({ holdings: scheduled, asOf, months: MAX_MONTHS }).map(
        ({ date, held, received }) => ({ date, held: toSent(held), received: toSent(received) }),
      ),
    },
  };
}

/** Converts with the rates net worth used, which has one for every currency in it. */
function createBaseConverter(baseCurrency: CurrencyCode, rates: readonly ExchangeRate[]) {
  return (money: Money): Decimal => {
    if (money.currency === baseCurrency) return money.amount;
    const rate = rates.find((candidate) => isRateForPair(candidate, money.currency, baseCurrency));
    const converted = rate === undefined ? undefined : convertMoney(money, { to: baseCurrency, rate });
    if (converted?.ok !== true) throw new Error(`No rate from ${money.currency} to ${baseCurrency}`);
    return converted.value.amount;
  };
}

/** Official inflation over the last 12 months published, to mention next to the assumption. */
export type RecentInflation = {
  readonly rate: Rate;
  readonly lastMonth: string;
  readonly publisher: string;
};

/** `undefined` when there are no figures for the currency, or they're too old. */
export async function findRecentInflation(
  currency: CurrencyCode,
  asOf: IsoDate,
): Promise<RecentInflation | undefined> {
  const index = await loadPriceIndex(currency);
  const last = index?.months.at(-1);
  if (index === undefined || last === undefined || findPriceIndexOn(index, asOf) === undefined) {
    return undefined;
  }
  const yearBefore = `${String(Number(last.month.slice(0, 4)) - 1)}${last.month.slice(4)}`;
  const base = index.months.find(({ month }) => month === yearBefore);
  if (base === undefined) return undefined;
  return {
    rate: createRate(last.value.dividedBy(base.value).minus(1)),
    lastMonth: last.month,
    publisher: index.publisher,
  };
}
