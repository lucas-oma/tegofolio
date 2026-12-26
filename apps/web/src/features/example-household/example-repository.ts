// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import {
  auditEvents,
  authSessions,
  householdMembers,
  tenantMembers,
  tenants,
  users,
  type Database,
} from "@tego/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";

/**
 * A person's example household (ADR-0032). Keyed by user, like finding their default household: it's how the
 * tenant is found in the first place.
 */
export function createExampleRepository(db: Database) {
  const findOwned = async (userId: string, isExample: boolean): Promise<TenantId | undefined> => {
    const [row] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .innerJoin(tenantMembers, eq(tenantMembers.organizationId, tenants.id))
      .where(
        and(
          eq(tenantMembers.userId, userId),
          eq(tenants.isExample, isExample),
          isExample ? eq(tenantMembers.role, "owner") : undefined,
        ),
      )
      .orderBy(asc(tenantMembers.createdAt))
      .limit(1);
    return row === undefined ? undefined : toTenantId(row.id);
  };

  return {
    /** The person's example, if they have one. */
    findExample: (userId: string) => findOwned(userId, true),
    /** The person's own household: the oldest that isn't an example. */
    findOwnHousehold: (userId: string) => findOwned(userId, false),

    async isExample(tenantId: TenantId): Promise<boolean> {
      const [row] = await db
        .select({ isExample: tenants.isExample })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      return row?.isExample === true;
    },

    /** Creates an empty example with its owner. `undefined` if the person already has one. */
    async createExample(
      userId: string,
      input: { readonly name: string; readonly ownerName: string },
    ): Promise<TenantId | undefined> {
      return db.transaction(async (transaction) => {
        // One at a time per person, so two clicks don't create two.
        await transaction.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
        const [existing] = await transaction
          .select({ id: tenants.id })
          .from(tenants)
          .innerJoin(tenantMembers, eq(tenantMembers.organizationId, tenants.id))
          .where(and(eq(tenantMembers.userId, userId), eq(tenants.isExample, true)))
          .limit(1);
        if (existing !== undefined) return undefined;
        const tenantId = toTenantId(uuidv7());
        const createdAt = new Date();
        await transaction.insert(tenants).values({
          id: tenantId,
          name: input.name,
          slug: `example-${tenantId}`,
          createdAt,
          isExample: true,
        });
        await transaction
          .insert(tenantMembers)
          .values({ id: uuidv7(), organizationId: tenantId, userId, role: "owner", createdAt });
        await transaction.insert(householdMembers).values({ tenantId, displayName: input.ownerName, userId });
        await transaction.insert(auditEvents).values({ tenantId, userId, action: "example_created" });
        return tenantId;
      });
    },

    /**
     * Deletes an example household with everything in it. `false`, changing nothing, unless it's an example and
     * the person owns it: a real household can never be deleted here.
     */
    async deleteExample(tenantId: TenantId, userId: string): Promise<boolean> {
      return db.transaction(async (transaction) => {
        const [owned] = await transaction
          .select({ id: tenants.id })
          .from(tenants)
          .innerJoin(tenantMembers, eq(tenantMembers.organizationId, tenants.id))
          .where(
            and(
              eq(tenants.id, tenantId),
              eq(tenants.isExample, true),
              eq(tenantMembers.userId, userId),
              eq(tenantMembers.role, "owner"),
            ),
          )
          .for("update")
          .limit(1);
        if (owned === undefined) return false;
        // Sessions that had it open go back to the person's own household.
        await transaction
          .update(authSessions)
          .set({ activeOrganizationId: null })
          .where(eq(authSessions.activeOrganizationId, tenantId));
        // The ledger only allows deleting what a person asked to delete (migration 0003).
        await transaction.execute(sql`set local tego.allow_ledger_delete = 'on'`);
        await transaction.delete(tenants).where(and(eq(tenants.id, tenantId), eq(tenants.isExample, true)));
        await transaction.insert(auditEvents).values({ tenantId, userId, action: "example_deleted" });
        return true;
      });
    },
  };
}

export type ExampleRepository = ReturnType<typeof createExampleRepository>;

function toTenantId(value: string): TenantId {
  const parsed = parseEntityId("tenant", value);
  if (!parsed.ok) throw new Error("Stored household id is invalid");
  return parsed.value;
}
