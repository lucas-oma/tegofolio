// SPDX-License-Identifier: AGPL-3.0-only
import { createRate, Decimal, planScheduledMoney, type CurrencyCode, type Rate } from "@tego/core";

import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import { type CalendarRepository } from "../fixed-income/calendar-repository";
import { getHouseholdCoverage, type CoverageDependencies } from "../insurance-coverage/coverage-service";
import { listNetWorthItems } from "../insurance-coverage/frozen-money";
import { PROJECTION_YEARS, type ScheduledMonthData } from "./projection-data";
import { loadDepositSchedules, toSentMonths, type ScheduledDeposit } from "./scheduled-deposits";

const MAX_MONTHS = Math.max(...PROJECTION_YEARS) * 12;

export type RolloverStart = {
  /** One entry per currency with deposits, the one with most deposits first. */
  readonly currencies: readonly {
    readonly currency: CurrencyCode;
    readonly months: readonly ScheduledMonthData[];
    /** What the deposits pay today, weighted by their principal. */
    readonly averageRate: Rate | undefined;
  }[];
  /** Deposits not counted because nobody knows when they'll pay. */
  readonly leftOut: readonly string[];
};

/**
 * What a rollover simulation starts from (ADR-0041 §3): the household's part of every deposit and bond with
 * payments ahead, by currency. The rate and the inflation assumed are applied in the person's browser.
 */
export async function getRolloverStart(
  context: TenantContext,
  dependencies: CoverageDependencies & { readonly calendar: CalendarRepository },
): Promise<RolloverStart> {
  const { tenantId } = context;
  const { asOf } = dependencies;
  const evaluated = await getHouseholdCoverage(context, dependencies);
  if (!evaluated.ok) return { currencies: [], leftOut: [] };
  const coverage = evaluated.value;
  const findSchedule = await loadDepositSchedules({ tenantId, asOf }, coverage, dependencies);

  const deposits: ScheduledDeposit[] = [];
  const leftOutIds = new Set(
    [...coverage.frozen.keys()].filter(
      (positionId) => coverage.positions.get(positionId)?.instrument.valuationMode === "accrual",
    ),
  );
  for (const item of listNetWorthItems(coverage)) {
    if (item.isDebt || item.holding === undefined || coverage.frozen.has(item.holding.positionId)) continue;
    const schedule = findSchedule(item);
    if (schedule.kind === "scheduled") deposits.push(schedule.deposit);
    if (schedule.kind === "undated") leftOutIds.add(item.holding.positionId);
  }

  const byCurrency = [...groupBy(deposits, ({ today }) => today.currency)].sort(
    ([a, first], [b, second]) => second.length - first.length || a.localeCompare(b),
  );
  return {
    currencies: byCurrency.map(([currency, group]) => ({
      currency,
      months: toSentMonths(
        planScheduledMoney({ holdings: group.map(({ holding }) => holding), asOf, months: MAX_MONTHS }),
      ),
      averageRate: calculateAverageRate(group),
    })),
    leftOut: [...leftOutIds].flatMap(
      (positionId) => coverage.positions.get(positionId)?.instrument.name ?? [],
    ),
  };
}

function calculateAverageRate(deposits: readonly ScheduledDeposit[]): Rate | undefined {
  let principal = new Decimal(0);
  let yearly = new Decimal(0);
  for (const { terms, fraction } of deposits) {
    const part = terms.principal.amount.times(fraction);
    principal = principal.plus(part);
    yearly = yearly.plus(part.times(terms.rate));
  }
  return principal.isZero() ? undefined : createRate(yearly.dividedBy(principal));
}
