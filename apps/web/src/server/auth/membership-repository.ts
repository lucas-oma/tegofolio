// SPDX-License-Identifier: AGPL-3.0-only
import { tenantMembers, tenants, type Database } from "@tego/db";
import { asc, eq, sql } from "drizzle-orm";

/**
 * The household a session starts in: the last one the person opened, or their oldest (ADR-0040 §5). Never the
 * example if they have another. This is the one lookup that isn't tenant-scoped, because it's how the tenant is
 * found in the first place.
 */
export async function findDefaultTenantIdForUser(db: Database, userId: string): Promise<string | undefined> {
  const [membership] = await db
    .select({ tenantId: tenantMembers.organizationId })
    .from(tenantMembers)
    .innerJoin(tenants, eq(tenants.id, tenantMembers.organizationId))
    .where(eq(tenantMembers.userId, userId))
    .orderBy(
      asc(tenants.isExample),
      sql`${tenantMembers.lastOpenedAt} desc nulls last`,
      asc(tenantMembers.createdAt),
    )
    .limit(1);
  return membership?.tenantId;
}
