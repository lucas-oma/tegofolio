// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { tenantMembers, tenants, users, type Database } from "@tego/db";
import { and, eq } from "drizzle-orm";

import { findFirstTenantIdForUser } from "../../server/auth/membership-repository";

/** A household as the app sees it. */
export type Household = {
  readonly tenantId: TenantId;
  readonly name: string;
};

/** Role of a user inside a household. */
export type HouseholdRole = "owner" | "admin" | "member";

/**
 * Household data access. Every function takes `tenantId` first and only ever touches that tenant's rows
 * (ADR-0008).
 */
export function createHouseholdRepository(db: Database) {
  return {
    /**
     * The user's default household (their oldest membership), for sessions that don't name one yet, such
     * as the session created by sign-up. The only lookup keyed by user rather than tenant.
     */
    async findDefaultTenantId(userId: string): Promise<string | undefined> {
      return findFirstTenantIdForUser(db, userId);
    },

    async findHousehold(tenantId: TenantId): Promise<Household | undefined> {
      const [row] = await db
        .select({ name: tenants.name })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      return row === undefined ? undefined : { tenantId, name: row.name };
    },

    /** A user's role and name, if they belong to the household. */
    async findMember(
      tenantId: TenantId,
      userId: string,
    ): Promise<{ readonly role: HouseholdRole; readonly userName: string } | undefined> {
      const [row] = await db
        .select({ role: tenantMembers.role, userName: users.name })
        .from(tenantMembers)
        .innerJoin(users, eq(tenantMembers.userId, users.id))
        .where(and(eq(tenantMembers.organizationId, tenantId), eq(tenantMembers.userId, userId)))
        .limit(1);
      return row === undefined ? undefined : { role: toHouseholdRole(row.role), userName: row.userName };
    },

    async findMemberRole(tenantId: TenantId, userId: string): Promise<HouseholdRole | undefined> {
      const [row] = await db
        .select({ role: tenantMembers.role })
        .from(tenantMembers)
        .where(and(eq(tenantMembers.organizationId, tenantId), eq(tenantMembers.userId, userId)))
        .limit(1);
      return row === undefined ? undefined : toHouseholdRole(row.role);
    },
  };
}

/** The household repository, as passed to services. */
export type HouseholdRepository = ReturnType<typeof createHouseholdRepository>;

function toHouseholdRole(role: string): HouseholdRole {
  return role === "owner" || role === "admin" ? role : "member";
}
