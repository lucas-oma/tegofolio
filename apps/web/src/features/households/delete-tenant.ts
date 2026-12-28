// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { apiKeys, authSessions, tenants, type Database } from "@tego/db";
import { eq, sql } from "drizzle-orm";

/**
 * Deletes a household with everything in it, its API keys included. Sessions that had it open go back to the
 * person's default one. Only inside a transaction that already checked who asks.
 */
export async function deleteTenant(transaction: Database, tenantId: TenantId): Promise<void> {
  await transaction
    .update(authSessions)
    .set({ activeOrganizationId: null })
    .where(eq(authSessions.activeOrganizationId, tenantId));
  // The sign-in library's keys only name their household in their metadata, so they don't go with it.
  await transaction.delete(apiKeys).where(sql`${apiKeys.metadata}::jsonb ->> 'tenantId' = ${tenantId}`);
  // The ledger only allows deleting what a person asked to delete (migration 0003).
  await transaction.execute(sql`set local tego.allow_ledger_delete = 'on'`);
  await transaction.delete(tenants).where(eq(tenants.id, tenantId));
}
