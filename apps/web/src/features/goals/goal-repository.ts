// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  createRate,
  Decimal,
  fromPercent,
  parseCurrencyCode,
  parseIsoDate,
  type IsoDate,
  type Money,
  type Rate,
  type TenantId,
} from "@tego/core";
import { accounts, goalAccounts, goals, tenants, type Database } from "@tego/db";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";

import { groupBy } from "../../server/group-by";
import { type GoalInput } from "./goal-schemas";

export type StoredGoal = {
  readonly id: string;
  readonly name: string;
  readonly target: Money;
  readonly targetDate: IsoDate;
  readonly annualReturn: Rate | undefined;
  readonly accounts: readonly { readonly accountId: string; readonly percent: Decimal }[];
};

export type SaveGoalOutcome =
  "saved" | "not_found" | "account_not_found" | "goal_name_taken" | "account_over_assigned";

/** Goals and the accounts that count toward them, scoped to one household. */
export function createGoalRepository(db: Database) {
  return {
    /** The one with the closest date first. */
    async listGoals(tenantId: TenantId): Promise<StoredGoal[]> {
      const rows = await db
        .select()
        .from(goals)
        .where(eq(goals.tenantId, tenantId))
        .orderBy(asc(goals.targetDate), asc(goals.name));
      const links = groupBy(
        await db
          .select()
          .from(goalAccounts)
          .where(eq(goalAccounts.tenantId, tenantId))
          .orderBy(asc(goalAccounts.createdAt), asc(goalAccounts.id)),
        ({ goalId }) => goalId,
      );
      return rows.map((row) => {
        const currency = parseCurrencyCode(row.currency);
        const targetDate = parseIsoDate(row.targetDate);
        if (!currency.ok || !targetDate.ok) throw new Error(`Goal ${row.id} can't be read`);
        return {
          id: row.id,
          name: row.name,
          target: createMoney(row.targetAmount, currency.value),
          targetDate: targetDate.value,
          annualReturn: row.annualReturn === null ? undefined : createRate(row.annualReturn),
          accounts: (links.get(row.id) ?? []).map(({ accountId, percent }) => ({
            accountId,
            percent: new Decimal(percent),
          })),
        };
      });
    },

    /** Adds a goal, or replaces one with its accounts when `goalId` names it. */
    async saveGoal(
      tenantId: TenantId,
      goalId: string | undefined,
      { accounts: chosen, annualReturnPercent, ...terms }: GoalInput,
    ): Promise<SaveGoalOutcome> {
      const values = {
        ...terms,
        annualReturn: annualReturnPercent === undefined ? null : fromPercent(annualReturnPercent).toFixed(),
      };
      return db.transaction(async (transaction) => {
        // One goal of a household is saved at a time, so an account's parts can't pass 100% between two.
        await transaction
          .select({ id: tenants.id })
          .from(tenants)
          .where(eq(tenants.id, tenantId))
          .for("no key update");
        const existing = await transaction
          .select({ id: goals.id, name: goals.name })
          .from(goals)
          .where(eq(goals.tenantId, tenantId));
        if (goalId !== undefined && !existing.some(({ id }) => id === goalId)) return "not_found";
        if (existing.some(({ id, name }) => id !== goalId && name === values.name)) return "goal_name_taken";

        const accountIds = chosen.map(({ accountId }) => accountId);
        if (accountIds.length > 0) {
          const found = await transaction
            .select({ id: accounts.id })
            .from(accounts)
            .where(
              and(
                eq(accounts.tenantId, tenantId),
                inArray(accounts.id, accountIds),
                isNull(accounts.deletedAt),
              ),
            )
            .orderBy(asc(accounts.id))
            .for("no key update");
          if (found.length !== accountIds.length) return "account_not_found";
          const elsewhere = await transaction
            .select({ accountId: goalAccounts.accountId, percent: goalAccounts.percent })
            .from(goalAccounts)
            .where(
              and(
                eq(goalAccounts.tenantId, tenantId),
                inArray(goalAccounts.accountId, accountIds),
                goalId === undefined ? undefined : ne(goalAccounts.goalId, goalId),
              ),
            );
          const isOverAssigned = [...sumPercentByAccount([...chosen, ...elsewhere]).values()].some((total) =>
            total.greaterThan(100),
          );
          if (isOverAssigned) return "account_over_assigned";
        }

        const row = { ...values, tenantId };
        const [saved] =
          goalId === undefined
            ? await transaction.insert(goals).values(row).returning({ id: goals.id })
            : await transaction
                .update(goals)
                .set(values)
                .where(and(eq(goals.tenantId, tenantId), eq(goals.id, goalId)))
                .returning({ id: goals.id });
        if (saved === undefined) throw new Error("Saving a goal returned no row");
        await transaction
          .delete(goalAccounts)
          .where(and(eq(goalAccounts.tenantId, tenantId), eq(goalAccounts.goalId, saved.id)));
        if (chosen.length > 0) {
          await transaction
            .insert(goalAccounts)
            .values(chosen.map((entry) => ({ ...entry, tenantId, goalId: saved.id })));
        }
        return "saved";
      });
    },

    /** `false` if it isn't the household's. */
    async deleteGoal(tenantId: TenantId, goalId: string): Promise<boolean> {
      const rows = await db
        .delete(goals)
        .where(and(eq(goals.tenantId, tenantId), eq(goals.id, goalId)))
        .returning({ id: goals.id });
      return rows.length > 0;
    },
  };
}

export type GoalRepository = ReturnType<typeof createGoalRepository>;

/** How much of each account is assigned, in percent. */
export function sumPercentByAccount(
  entries: readonly { readonly accountId: string; readonly percent: Decimal | string }[],
): ReadonlyMap<string, Decimal> {
  const totals = new Map<string, Decimal>();
  for (const { accountId, percent } of entries) {
    totals.set(accountId, (totals.get(accountId) ?? new Decimal(0)).plus(percent));
  }
  return totals;
}
