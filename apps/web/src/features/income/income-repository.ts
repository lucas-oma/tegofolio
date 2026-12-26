// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  parseCurrencyCode,
  parseIsoDate,
  type IsoDate,
  type Money,
  type TenantId,
} from "@tego/core";
import { activities, positions, type Database } from "@tego/db";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { isNotReversed } from "../fixed-income/reverse-activities";

/** Interest or a dividend that was received. */
export type ReceivedIncome = {
  readonly type: "interest" | "dividend";
  readonly accountId: string;
  readonly date: IsoDate;
  /** After the tax withheld. */
  readonly amount: Money;
};

/** Income data access, scoped to one household. */
export function createIncomeRepository(db: Database) {
  return {
    /** Everything received, oldest first, except what was undone. */
    async listReceivedIncome(tenantId: TenantId): Promise<readonly ReceivedIncome[]> {
      const rows = await db
        .select({
          type: activities.type,
          accountId: activities.accountId,
          date: activities.activityDate,
          amount: activities.amount,
          currency: activities.currency,
        })
        .from(activities)
        .innerJoin(positions, eq(activities.positionId, positions.id))
        .where(
          and(
            eq(activities.tenantId, tenantId),
            inArray(activities.type, ["interest", "dividend"]),
            isNull(activities.reversesActivityId),
            isNotReversed(),
            isNull(positions.deletedAt),
          ),
        )
        .orderBy(asc(activities.activityDate), asc(activities.id));
      return rows.flatMap(({ type, accountId, date, amount, currency }): ReceivedIncome[] => {
        const parsedDate = parseIsoDate(date);
        const parsedCurrency = parseCurrencyCode(currency);
        if (!parsedDate.ok || !parsedCurrency.ok) return [];
        return [
          {
            type: type === "dividend" ? "dividend" : "interest",
            accountId,
            date: parsedDate.value,
            amount: createMoney(amount, parsedCurrency.value),
          },
        ];
      });
    },
  };
}

export type IncomeRepository = ReturnType<typeof createIncomeRepository>;
