// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate, type TenantId } from "@tego/core";
import { activities, type Database } from "@tego/db";
import { sql } from "drizzle-orm";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Entries nobody has reversed yet. */
export const isNotReversed = () =>
  sql`not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = ${activities.id})`;

/** Undoes ledger entries by appending a reversal for each: the ledger is append-only. */
export async function reverseActivities(
  transaction: Transaction,
  tenantId: TenantId,
  entries: readonly (typeof activities.$inferSelect)[],
  reversal: { readonly reversedOn: IsoDate; readonly createdBy: string },
): Promise<void> {
  for (const entry of entries) {
    await transaction.insert(activities).values({
      tenantId,
      accountId: entry.accountId,
      positionId: entry.positionId,
      type: entry.type,
      activityDate: reversal.reversedOn,
      quantity: entry.quantity,
      amount: entry.amount,
      feeAmount: entry.feeAmount,
      currency: entry.currency,
      reversesActivityId: entry.id,
      createdBy: reversal.createdBy,
    });
  }
}
