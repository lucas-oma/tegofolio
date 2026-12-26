// SPDX-License-Identifier: AGPL-3.0-only
import {
  addDays,
  addMonths,
  calculateDaysBetween,
  parseIsoDate,
  type CurrencyCode,
  type IsoDate,
  type Money,
} from "@tego/core";

import { type TenantContext } from "../../server/tenant-context";
import { getHouseholdCoverage, type CoverageDependencies } from "../insurance-coverage/coverage-service";
import { getNetWorth } from "./net-worth-service";

/** A rate this many days older than the date it's used for is noted. */
const OLD_RATE_DAYS = 31;

/** Net worth at the end of a day, and what was missing to work it out. */
export type NetWorthPoint = {
  readonly date: IsoDate;
  /** `undefined` when an exchange rate is missing: nothing can be added up without it. */
  readonly total: Money | undefined;
  readonly missingCurrencies: readonly string[];
  /** Products left out of the total because their value on that day isn't known. */
  readonly missingValues: readonly string[];
  readonly hasOldRate: boolean;
};

/** The last days of the months from `since` to `asOf`, and `asOf` itself; at most `limit`, the latest. */
export function listMonthEnds(since: IsoDate, asOf: IsoDate, limit: number): readonly IsoDate[] {
  const dates = [asOf];
  const monthStart = parseIsoDate(`${asOf.slice(0, 7)}-01`);
  if (!monthStart.ok) return dates;
  for (let index = 0; dates.length < limit; index += 1) {
    const monthEnd = addDays(addMonths(monthStart.value, -index), -1);
    if (monthEnd < since) break;
    dates.push(monthEnd);
  }
  return dates.reverse();
}

/**
 * Net worth over time (ADR-0037 §4), calculated on each call with the same function as today's: what was held
 * at each month end, at the values and exchange rates known by then. Nothing is estimated.
 */
export async function getNetWorthHistory(
  context: TenantContext,
  dependencies: Omit<CoverageDependencies, "isPast"> & {
    readonly baseCurrency: CurrencyCode;
    readonly months: number;
  },
): Promise<readonly NetWorthPoint[]> {
  const { asOf, months, balances } = dependencies;
  const since = await balances.findFirstDay(context.tenantId);
  if (since === undefined) return [];
  // The rules are the same for every date: each one picks its version.
  const rules = dependencies.loadRules();
  const shared = { ...dependencies, loadRules: () => rules };
  const points: NetWorthPoint[] = [];
  for (const date of listMonthEnds(since, asOf, months + 1)) {
    points.push(await calculatePoint(context, { ...shared, asOf: date, isPast: date !== asOf }));
  }
  return points;
}

async function calculatePoint(
  context: TenantContext,
  dependencies: CoverageDependencies & { readonly baseCurrency: CurrencyCode },
): Promise<NetWorthPoint> {
  const { asOf: date } = dependencies;
  const empty = { date, total: undefined, missingCurrencies: [], missingValues: [], hasOldRate: false };
  const coverage = await getHouseholdCoverage(context, dependencies);
  if (!coverage.ok) return empty;
  const missingValues = coverage.value.undetermined.flatMap(({ positionId, reason }) => {
    const name = coverage.value.positions.get(positionId)?.instrument.name;
    return reason === "missing_value" && name !== undefined ? [name] : [];
  });
  const netWorth = await getNetWorth(context, coverage.value, dependencies);
  if (!netWorth.ok) {
    const currencies = netWorth.error.details?.["currencies"];
    return {
      ...empty,
      missingValues,
      missingCurrencies: Array.isArray(currencies) ? currencies.map(String) : [],
    };
  }
  const hasOldRate = netWorth.value.rates.some(({ rateDate }) => {
    const rateDay = parseIsoDate(rateDate);
    return rateDay.ok && calculateDaysBetween(rateDay.value, date) > OLD_RATE_DAYS;
  });
  return { ...empty, total: netWorth.value.total, missingValues, hasOldRate };
}
