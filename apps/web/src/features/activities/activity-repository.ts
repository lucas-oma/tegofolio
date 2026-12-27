// SPDX-License-Identifier: AGPL-3.0-only
import { ACTIVITY_TYPES, Decimal, type TenantId } from "@tego/core";
import { activities, type Database } from "@tego/db";
import { and, desc, eq, sql } from "drizzle-orm";

import { type Page, type PaginationQuery } from "../../server/api/pagination";
import { type ActivityResponse } from "./activity-response";

const plain = (value: string) => new Decimal(value).toFixed();

/** Reads the household's ledger. */
export function createActivityRepository(db: Database) {
  return {
    /**
     * A page of the ledger, newest first, corrections included. `undefined` if the cursor isn't one of the
     * household's entries.
     */
    async listActivities(
      tenantId: TenantId,
      { cursor, limit }: PaginationQuery,
    ): Promise<Page<ActivityResponse> | undefined> {
      if (cursor !== undefined) {
        const [known] = await db
          .select({ id: activities.id })
          .from(activities)
          .where(and(eq(activities.tenantId, tenantId), sql`${activities.id}::text = ${cursor}`))
          .limit(1);
        if (known === undefined) return undefined;
      }
      const rows = await db
        .select()
        .from(activities)
        .where(
          and(
            eq(activities.tenantId, tenantId),
            cursor === undefined
              ? undefined
              : sql`(${activities.activityDate}, ${activities.createdAt}, ${activities.id}) < (select seen.activity_date, seen.created_at, seen.id from ${activities} as seen where seen.tenant_id = ${tenantId} and seen.id::text = ${cursor})`,
          ),
        )
        .orderBy(desc(activities.activityDate), desc(activities.createdAt), desc(activities.id))
        .limit(limit + 1);
      const data = rows.slice(0, limit).map((row): ActivityResponse => {
        const type = ACTIVITY_TYPES.find((candidate) => candidate === row.type);
        if (type === undefined) throw new Error(`Unknown activity type in ${row.id}`);
        return {
          id: row.id,
          accountId: row.accountId,
          positionId: row.positionId,
          type,
          date: row.activityDate,
          amount: { amount: plain(row.amount), currency: row.currency },
          quantity: row.quantity === null ? null : plain(row.quantity),
          fee: row.feeAmount === null ? null : { amount: plain(row.feeAmount), currency: row.currency },
          reversesActivityId: row.reversesActivityId,
          note: row.note,
        };
      });
      return { data, nextCursor: rows.length > limit ? (data.at(-1)?.id ?? null) : null };
    },
  };
}
