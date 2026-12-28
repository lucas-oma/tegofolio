// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseEntityId, type Result, type TenantId } from "@tego/core";
import { auditEvents, authSessions, tenantMembers, tenants, users, type Database } from "@tego/db";
import { and, asc, eq, isNull, ne } from "drizzle-orm";

import { findDefaultTenantIdForUser } from "../../server/auth/membership-repository";
import { type AppError } from "../../server/domain-error-mapping";
import { deleteTenant } from "./delete-tenant";

/** A household as the app sees it. */
export type Household = {
  readonly tenantId: TenantId;
  readonly name: string;
};

/** Role of a user inside a household. */
export type HouseholdRole = "owner" | "admin" | "member";

/** A household in the list of the ones a person can open. */
export type HouseholdSummary = Household & {
  readonly role: HouseholdRole;
  readonly isExample: boolean;
  readonly createdAt: Date;
  /** `null` if they never chose it on the page. */
  readonly lastOpenedAt: Date | null;
};

/**
 * Household data access. Every function takes `tenantId` first and only ever touches that tenant's rows
 * (ADR-0008).
 */
export function createHouseholdRepository(db: Database) {
  return {
    /**
     * The user's default household, for sessions that don't name one yet, such as the session created by
     * sign-up. Keyed by user rather than tenant, like the list.
     */
    async findDefaultTenantId(userId: string): Promise<string | undefined> {
      return findDefaultTenantIdForUser(db, userId);
    },

    /** Every household the user belongs to, the example included, oldest first. */
    async listHouseholds(userId: string): Promise<HouseholdSummary[]> {
      const rows = await db
        .select({
          id: tenants.id,
          name: tenants.name,
          role: tenantMembers.role,
          isExample: tenants.isExample,
          createdAt: tenants.createdAt,
          lastOpenedAt: tenantMembers.lastOpenedAt,
        })
        .from(tenantMembers)
        .innerJoin(tenants, eq(tenants.id, tenantMembers.organizationId))
        .where(eq(tenantMembers.userId, userId))
        .orderBy(asc(tenants.createdAt), asc(tenants.id));
      return rows.map(({ id, role, ...row }) => ({
        ...row,
        tenantId: toTenantId(id),
        role: toHouseholdRole(role),
      }));
    },

    /**
     * Records that the user opened this household, so it's the one they sign in to next. Their sessions that
     * don't name one yet are fixed to what they show now: opening one here never changes another device's.
     */
    async recordOpened(tenantId: TenantId, userId: string): Promise<void> {
      await db.transaction(async (transaction) => {
        const current = await findDefaultTenantIdForUser(transaction, userId);
        await transaction
          .update(authSessions)
          .set({ activeOrganizationId: current ?? null })
          .where(and(eq(authSessions.userId, userId), isNull(authSessions.activeOrganizationId)));
        await transaction
          .update(tenantMembers)
          .set({ lastOpenedAt: new Date() })
          .where(and(eq(tenantMembers.organizationId, tenantId), eq(tenantMembers.userId, userId)));
      });
    },

    /**
     * Deletes a household for good, with everything in it. Only its owner can, and never their last one; the
     * example has its own way (ADR-0032).
     */
    async deleteHousehold(tenantId: TenantId, userId: string): Promise<Result<undefined, AppError>> {
      return db.transaction(async (transaction) => {
        // One at a time per person, so two at the same moment can't delete the last two.
        await transaction.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
        const own = await transaction
          .select({ id: tenants.id, role: tenantMembers.role })
          .from(tenantMembers)
          .innerJoin(tenants, eq(tenants.id, tenantMembers.organizationId))
          .where(and(eq(tenantMembers.userId, userId), ne(tenants.isExample, true)));
        const household = own.find(({ id }) => id === tenantId);
        if (household === undefined) return err({ code: "not_found" });
        if (household.role !== "owner") return err({ code: "forbidden" });
        if (own.length === 1) return err({ code: "last_household" });
        await deleteTenant(transaction, tenantId);
        await transaction.insert(auditEvents).values({ tenantId, userId, action: "household_deleted" });
        return ok(undefined);
      });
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

function toTenantId(value: string): TenantId {
  const parsed = parseEntityId("tenant", value);
  if (!parsed.ok) throw new Error("Stored household id is invalid");
  return parsed.value;
}

function toHouseholdRole(role: string): HouseholdRole {
  return role === "owner" || role === "admin" ? role : "member";
}
