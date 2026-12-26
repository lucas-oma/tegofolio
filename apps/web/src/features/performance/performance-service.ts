// SPDX-License-Identifier: AGPL-3.0-only
import {
  addDays,
  calculateDaysBetween,
  calculateGain,
  calculatePriceRisk,
  combineMoneyHistories,
  compareWithIndex,
  convertMoneyHistory,
  convertWithRates,
  createFixedIncomeMoneyHistory,
  createGrowthSeries,
  createMoney,
  createUnitMoneyHistory,
  Decimal,
  takeMoneyHistoryPart,
  type CurrencyCode,
  type FixedIncomeValuation,
  type GrowthPoint,
  type IsoDate,
  type Money,
  type MoneyHistory,
  type PriceRisk,
  type RateFinder,
} from "@tego/core";
import { findPriceIndexOn, loadPriceIndex } from "@tego/jurisdictions-loader/price-index";

import { type TenantContext } from "../../server/tenant-context";
import { type OwnerRepository } from "../accounts/owner-repository";
import { calculateHouseholdFractionByAccount } from "../accounts/owner-service";
import { loadDepositValuations, type ReturnsDependencies } from "../fixed-income/returns-service";
import { type FxRateRepository } from "../fx/fx-rate-repository";
import { loadRateFinder } from "../fx/load-rate-finder";
import { toReturnsInput } from "../investments/investment-service";
import { type EarningProduct, type PerformanceRepository } from "./performance-repository";

/** Why what a product earned can't be worked out. */
export type LeftOutReason = "missing_data" | "missing_fx_rate";

export type ProductGain = Omit<EarningProduct, "units"> & { readonly gain: Money };

/** What the money is worth next to what it would be worth had it followed something else. */
export type Comparison = {
  readonly from: IsoDate;
  readonly value: Money;
  readonly indexValue: Money;
  readonly difference: Money;
  /** Yearly, as fractions; `undefined` with less than a year, where they'd exaggerate. */
  readonly yearly: { readonly own: Decimal; readonly index: Decimal } | undefined;
};

export type InflationComparison = {
  readonly currency: CurrencyCode;
  readonly result:
    | {
        readonly status: "compared";
        readonly comparison: Comparison;
        readonly lastMonth: string;
        readonly publisher: string;
        readonly sourceUrl: string | undefined;
      }
    /** `no_index`: no pack has it. `not_covered`: it has no figures for some date. */
    | { readonly status: "no_index" | "not_covered" };
};

export type ProductComparison = {
  readonly positionId: string;
  readonly name: string;
  readonly comparison: Comparison;
};

export type ProductRisk = { readonly positionId: string; readonly name: string; readonly risk: PriceRisk };

export type Performance = {
  readonly gains: readonly ProductGain[];
  readonly total: Money;
  readonly leftOut: readonly { readonly name: string; readonly reason: LeftOutReason }[];
  readonly inflation: readonly InflationComparison[];
  readonly comparisons: readonly ProductComparison[];
  readonly risks: readonly ProductRisk[];
  /** Held in units, without enough prices to say how much they move. */
  readonly withoutRisk: readonly string[];
};

const DAYS_IN_YEAR = 365;
/** An older price would compare one day with another. */
const MAX_PRICE_AGE_DAYS = 31;

type Item = {
  readonly product: EarningProduct;
  readonly fraction: Decimal;
  readonly valuation: FixedIncomeValuation | undefined;
};

/** The household's part of what happened to a product since `from`; `undefined` if something isn't known. */
function createHistory(
  { product: { units }, fraction, valuation }: Item,
  from: IsoDate | undefined,
  asOf: IsoDate,
): MoneyHistory | undefined {
  let history: MoneyHistory | undefined;
  if (units !== undefined) {
    const created = createUnitMoneyHistory({
      ...toReturnsInput(units, asOf),
      prices: units.prices,
      from,
      asOf,
    });
    history = created.ok ? created.value : undefined;
  } else if (valuation !== undefined) {
    history = createFixedIncomeMoneyHistory(valuation, { from, asOf });
  }
  return history === undefined ? undefined : takeMoneyHistoryPart(history, fraction);
}

/** Whether anything was held during the period. */
const isActive = ({ flows, value }: MoneyHistory): boolean =>
  !value.isZero() || flows.some(({ amount }) => !amount.isZero());

function compare(
  history: MoneyHistory,
  indexOn: (date: IsoDate) => Decimal | undefined,
): Comparison | undefined {
  const compared = compareWithIndex(history, indexOn);
  const [from] = history.flows
    .filter(({ amount }) => !amount.isZero())
    .map(({ date }) => date)
    .sort();
  if (compared === undefined || from === undefined) return undefined;
  const { currency, asOf, value } = history;
  const { xirr, indexXirr } = compared;
  return {
    from,
    value: createMoney(value, currency),
    indexValue: createMoney(compared.indexValue, currency),
    difference: createMoney(compared.difference, currency),
    yearly:
      xirr === undefined || indexXirr === undefined || calculateDaysBetween(from, asOf) < DAYS_IN_YEAR
        ? undefined
        : { own: xirr, index: indexXirr },
  };
}

async function compareWithInflation(
  currency: CurrencyCode,
  history: MoneyHistory,
): Promise<InflationComparison["result"]> {
  const index = await loadPriceIndex(currency);
  const lastMonth = index?.months.at(-1)?.month;
  if (index === undefined || lastMonth === undefined) return { status: "no_index" };
  const comparison = compare(history, (date) => findPriceIndexOn(index, date));
  return comparison === undefined
    ? { status: "not_covered" }
    : {
        status: "compared",
        comparison,
        lastMonth,
        publisher: index.publisher,
        sourceUrl: index.source.url,
      };
}

function findLevelOn(series: readonly GrowthPoint[], date: IsoDate): Decimal | undefined {
  const latest = series.findLast((point) => point.date <= date);
  return latest === undefined || latest.date < addDays(date, -MAX_PRICE_AGE_DAYS) ? undefined : latest.level;
}

/**
 * What each product earned in a period, how that compares with inflation and with what the household holds
 * that has a price, and how much those prices move (ADR-0037 §5). Only the household's part, in its currency.
 * What can't be worked out is named, never estimated.
 */
export async function getPerformance(
  context: TenantContext,
  { from, asOf }: { readonly from: IsoDate | undefined; readonly asOf: IsoDate },
  dependencies: ReturnsDependencies & {
    readonly performance: PerformanceRepository;
    readonly owners: OwnerRepository;
    readonly fxRates: FxRateRepository;
    readonly baseCurrency: CurrencyCode;
  },
): Promise<Performance> {
  const { tenantId } = context;
  const { baseCurrency } = dependencies;
  const [products, owners, valuations] = await Promise.all([
    dependencies.performance.listEarningProducts(tenantId),
    dependencies.owners.listAccountOwners(tenantId),
    loadDepositValuations({ tenantId, asOf }, dependencies),
  ]);
  const fractions = calculateHouseholdFractionByAccount(owners);
  const valuationById = new Map(valuations.map(({ positionId, valuation }) => [positionId, valuation]));
  const items = products
    .map((product): Item => ({
      product,
      fraction: fractions.get(product.accountId) ?? new Decimal(1),
      valuation: valuationById.get(product.positionId),
    }))
    // A deposit that hasn't started has nothing to tell yet.
    .filter(({ valuation }) => valuation === undefined || valuation.terms.startDate <= asOf);

  const currencyOf = ({ product, valuation }: Item): CurrencyCode | undefined =>
    product.units?.currency ?? valuation?.terms.principal.currency;
  const startOf = ({ product, valuation }: Item): readonly IsoDate[] => {
    const start = product.units?.opening?.date ?? valuation?.terms.startDate;
    return start === undefined ? [] : [start, ...(product.units?.entries.map(({ date }) => date) ?? [])];
  };
  const [earliest = asOf] = [...items.flatMap(startOf), ...(from === undefined ? [] : [from])].sort();
  const rateOn = await loadRateFinder(dependencies.fxRates, tenantId, {
    to: baseCurrency,
    currencies: items.flatMap((item) => currencyOf(item) ?? []),
    from: earliest,
    until: asOf,
  });

  const gains: ProductGain[] = [];
  const leftOut: Performance["leftOut"][number][] = [];
  const histories: MoneyHistory[] = [];
  for (const item of items) {
    const { units: _units, ...product } = item.product;
    const history = createHistory(item, from, asOf);
    if (history === undefined) {
      leftOut.push({ name: product.name, reason: "missing_data" });
      continue;
    }
    if (!isActive(history)) continue;
    histories.push(history);
    const converted = convertMoneyHistory(history, baseCurrency, rateOn);
    if (converted.ok)
      gains.push({ ...product, gain: createMoney(calculateGain(converted.value), baseCurrency) });
    else leftOut.push({ name: product.name, reason: "missing_fx_rate" });
  }
  gains.sort((a, b) => b.gain.amount.comparedTo(a.gain.amount));

  const inflation: InflationComparison[] = [];
  for (const currency of [...new Set(histories.map((history) => history.currency))].sort()) {
    const inCurrency = histories.filter((history) => history.currency === currency);
    inflation.push({
      currency,
      result: await compareWithInflation(currency, combineMoneyHistories(inCurrency, { currency, asOf })),
    });
  }

  const priced = items.flatMap(({ product }) =>
    product.units?.opening === undefined
      ? []
      : [
          {
            positionId: product.positionId,
            name: product.name,
            currency: product.units.currency,
            series: createGrowthSeries({
              ...toReturnsInput(product.units, asOf),
              // Units typed again hide when they were bought, not since when the prices count.
              opening: product.units.opening,
              prices: product.units.prices,
            }),
          },
        ],
  );
  const risks: ProductRisk[] = [];
  const withoutRisk: string[] = [];
  for (const { positionId, name, series } of priced) {
    const risk = calculatePriceRisk(series);
    if (risk === undefined) withoutRisk.push(name);
    else risks.push({ positionId, name, risk });
  }

  return {
    gains,
    total: createMoney(
      gains.reduce((sum, { gain }) => sum.plus(gain.amount), new Decimal(0)),
      baseCurrency,
    ),
    leftOut,
    inflation,
    comparisons: priced.flatMap(({ positionId, name, currency, series }) => {
      const comparison = compareWithProduct({ items, series, currency, from, asOf, baseCurrency, rateOn });
      return comparison === undefined ? [] : [{ positionId, name, comparison }];
    }),
    risks,
    withoutRisk,
  };
}

/**
 * Everything the household holds, as if it had been in one of its own products since the product has prices.
 * `undefined` when there's nothing else to compare, or a price or an exchange rate is missing.
 */
function compareWithProduct(options: {
  readonly items: readonly Item[];
  readonly series: readonly GrowthPoint[];
  readonly currency: CurrencyCode;
  readonly from: IsoDate | undefined;
  readonly asOf: IsoDate;
  readonly baseCurrency: CurrencyCode;
  readonly rateOn: RateFinder;
}): Comparison | undefined {
  const { items, series, currency, from, asOf, baseCurrency, rateOn } = options;
  const [first] = series;
  if (first === undefined || items.length < 2 || first.date >= asOf) return undefined;
  const start = from !== undefined && from > first.date ? from : first.date;
  const histories: MoneyHistory[] = [];
  for (const item of items) {
    const history = createHistory(item, start, asOf);
    if (history === undefined) return undefined;
    if (!isActive(history)) continue;
    const converted = convertMoneyHistory(history, baseCurrency, rateOn);
    if (!converted.ok) return undefined;
    histories.push(converted.value);
  }
  return compare(combineMoneyHistories(histories, { currency: baseCurrency, asOf }), (date) => {
    const level = findLevelOn(series, date);
    if (level === undefined) return undefined;
    const rate = currency === baseCurrency ? undefined : rateOn(currency, date);
    return convertWithRates(createMoney(level, currency), baseCurrency, rate === undefined ? [] : [rate])
      ?.amount;
  });
}

/** The gains added up by account or type, largest first; each product by itself when `by` is `product`. */
export function groupGains(
  gains: readonly ProductGain[],
  by: "product" | "account" | "type",
): readonly { readonly key: string; readonly name: string; readonly gain: Money }[] {
  const groups = new Map<string, { key: string; name: string; gain: Money }>();
  for (const { positionId, name, accountId, accountName, instrumentType, gain } of gains) {
    const [key, label] =
      by === "product"
        ? [positionId, name]
        : by === "account"
          ? [accountId, accountName]
          : [instrumentType, instrumentType];
    const group = groups.get(key);
    const total = group === undefined ? gain.amount : group.gain.amount.plus(gain.amount);
    groups.set(key, { key, name: label, gain: createMoney(total, gain.currency) });
  }
  return [...groups.values()].sort((a, b) => b.gain.amount.comparedTo(a.gain.amount));
}
