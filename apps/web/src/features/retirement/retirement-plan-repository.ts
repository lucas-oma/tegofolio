// SPDX-License-Identifier: AGPL-3.0-only
import {
  createRate,
  Decimal,
  parseCurrencyCode,
  type CurrencyCode,
  type Rate,
  type TenantId,
} from "@tego/core";
import { retirementPlans, type Database } from "@tego/db";
import { eq } from "drizzle-orm";

import { type RetirementPlanInput } from "./retirement-plan-schemas";

export type StoredRetirementPlan = {
  readonly retirementYear: number;
  readonly lastYear: number;
  readonly currency: CurrencyCode;
  readonly yearlySpending: Decimal;
  readonly yearlyIncome: Decimal;
  readonly monthlySaving: Decimal;
  readonly annualReturn: Rate;
  readonly annualVolatility: Rate;
  readonly inflation: Rate;
};

/** The household's one retirement plan. */
export function createRetirementPlanRepository(db: Database) {
  return {
    async findPlan(tenantId: TenantId): Promise<StoredRetirementPlan | undefined> {
      const [row] = await db.select().from(retirementPlans).where(eq(retirementPlans.tenantId, tenantId));
      if (row === undefined) return undefined;
      const currency = parseCurrencyCode(row.currency);
      if (!currency.ok) throw new Error("The retirement plan can't be read");
      return {
        retirementYear: row.retirementYear,
        lastYear: row.lastYear,
        currency: currency.value,
        yearlySpending: new Decimal(row.yearlySpending),
        yearlyIncome: new Decimal(row.yearlyIncome),
        monthlySaving: new Decimal(row.monthlySaving),
        annualReturn: createRate(row.annualReturn),
        annualVolatility: createRate(row.annualVolatility),
        inflation: createRate(row.inflation),
      };
    },

    /** Replaces the one there was. */
    async savePlan(tenantId: TenantId, plan: RetirementPlanInput): Promise<void> {
      await db
        .insert(retirementPlans)
        .values({ ...plan, tenantId })
        .onConflictDoUpdate({ target: retirementPlans.tenantId, set: { ...plan, updatedAt: new Date() } });
    },

    async deletePlan(tenantId: TenantId): Promise<void> {
      await db.delete(retirementPlans).where(eq(retirementPlans.tenantId, tenantId));
    },
  };
}

export type RetirementPlanRepository = ReturnType<typeof createRetirementPlanRepository>;
