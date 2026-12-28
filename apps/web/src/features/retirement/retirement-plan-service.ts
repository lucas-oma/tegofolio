// SPDX-License-Identifier: AGPL-3.0-only
import {
  createSeededRandom,
  Decimal,
  ok,
  planRetirementYears,
  simulateRetirement,
  type IsoDate,
  type Result,
  type RetirementSimulation,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { readScheduledMonths } from "../projection/projection-data";
import {
  getProjectionStart,
  type ProjectionDependencies,
  type ProjectionStart,
} from "../projection/projection-service";
import { type RetirementPlanRepository, type StoredRetirementPlan } from "./retirement-plan-repository";
import { type RetirementPlanInput } from "./retirement-plan-schemas";

const RUNS = 1000;
/** Always the same futures, so the result only changes when the plan or the money does. */
const SEED = 20_270_101;

export type RetirementOutlook = {
  readonly start: ProjectionStart;
  /** Only when there's money to start from. */
  readonly simulation: RetirementSimulation | undefined;
};

/** Tries the household's plan on today's money: debts are subtracted, and property isn't counted. */
export async function simulateRetirementPlan(
  context: TenantContext,
  plan: StoredRetirementPlan,
  dependencies: Omit<ProjectionDependencies, "baseCurrency">,
): Promise<RetirementOutlook> {
  const { asOf } = dependencies;
  const { dates, ...years } = planRetirementYears({ asOf, ...plan });
  const start = await getProjectionStart(
    context,
    { ...dependencies, baseCurrency: plan.currency },
    years.yearsToLast,
  );
  if (start.status !== "ready") return { start, simulation: undefined };
  const { data } = start;
  return {
    start,
    simulation: simulateRetirement({
      start: { growing: new Decimal(data.growing), fixed: new Decimal(data.fixed) },
      months: readScheduledMonths(data.months),
      dates,
      assumptions: { ...plan, ...years },
      runs: RUNS,
      random: createSeededRandom(SEED),
    }),
  };
}

/** `true` when the last year of a plan already passed, so it needs new years. */
export function isPlanOver(plan: StoredRetirementPlan, asOf: IsoDate): boolean {
  return plan.lastYear < Number(asOf.slice(0, 4));
}

/** Saves the household's plan, replacing the one there was. */
export async function saveRetirementPlan(
  context: TenantContext,
  plan: RetirementPlanInput,
  plans: RetirementPlanRepository,
): Promise<Result<void, AppError>> {
  await plans.savePlan(context.tenantId, plan);
  return ok(undefined);
}

/** Deletes it. No account or money changes. */
export async function deleteRetirementPlan(
  context: TenantContext,
  plans: RetirementPlanRepository,
): Promise<Result<void, AppError>> {
  await plans.deletePlan(context.tenantId);
  return ok(undefined);
}
