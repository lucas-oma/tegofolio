// SPDX-License-Identifier: AGPL-3.0-only
import { tenantMembers, type Database } from "@tego/db";
import { asc, eq } from "drizzle-orm";

/**
 * The household a user lands in when a new session starts: their oldest membership. This is the one
 * lookup that isn't tenant-scoped, because it's how the tenant is found in the first place.
 */
export async function findFirstTenantIdForUser(db: Database, userId: string): Promise<string | undefined> {
  const [membership] = await db
    .select({ tenantId: tenantMembers.organizationId })
    .from(tenantMembers)
    .where(eq(tenantMembers.userId, userId))
    .orderBy(asc(tenantMembers.createdAt))
    .limit(1);
  return membership?.tenantId;
}
