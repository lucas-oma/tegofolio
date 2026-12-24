// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { accountOwners, accounts, householdMembers, type Database } from "@tego/db";
import { and, asc, eq, isNull } from "drizzle-orm";

/** An owner of an account: a household member, or someone outside it known by name (ADR-0027). */
export type AccountOwner = {
  readonly accountOwnerId: string;
  readonly accountId: string;
  /** `null` for someone outside the household. */
  readonly householdMemberId: string | null;
  readonly name: string;
  readonly shareType: string;
  readonly shareValue: string | null;
};

export type HouseholdMember = { readonly householdMemberId: string; readonly name: string };

export type NewAccountOwner =
  | { readonly kind: "member"; readonly householdMemberId: string }
  | { readonly kind: "new_member"; readonly name: string }
  | { readonly kind: "external"; readonly name: string };

/** Account ownership data access, scoped to one household. */
export function createOwnerRepository(db: Database) {
  return {
    async listMembers(tenantId: TenantId): Promise<HouseholdMember[]> {
      return db
        .select({ householdMemberId: householdMembers.id, name: householdMembers.displayName })
        .from(householdMembers)
        .where(and(eq(householdMembers.tenantId, tenantId), isNull(householdMembers.deletedAt)))
        .orderBy(asc(householdMembers.createdAt), asc(householdMembers.id));
    },

    /** Owners of every account of the household, in the order they were added. */
    async listAccountOwners(tenantId: TenantId): Promise<AccountOwner[]> {
      const rows = await db
        .select({ owner: accountOwners, memberName: householdMembers.displayName })
        .from(accountOwners)
        .leftJoin(householdMembers, eq(accountOwners.householdMemberId, householdMembers.id))
        .where(eq(accountOwners.tenantId, tenantId))
        .orderBy(asc(accountOwners.createdAt), asc(accountOwners.id));
      return rows.map(({ owner, memberName }) => ({
        accountOwnerId: owner.id,
        accountId: owner.accountId,
        householdMemberId: owner.householdMemberId,
        name: memberName ?? owner.externalName ?? "",
        shareType: owner.shareType,
        shareValue: owner.shareValue,
      }));
    },

    /** Adds an owner with an equal share. The account must belong to the household. */
    async addOwner(
      tenantId: TenantId,
      accountId: string,
      owner: NewAccountOwner,
    ): Promise<"added" | "account_not_found" | "member_not_found" | "already_added"> {
      return db.transaction(async (transaction) => {
        const [account] = await transaction
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId), isNull(accounts.deletedAt)))
          .for("update")
          .limit(1);
        if (account === undefined) return "account_not_found";

        let householdMemberId: string | null = null;
        if (owner.kind === "member") {
          const [member] = await transaction
            .select({ id: householdMembers.id })
            .from(householdMembers)
            .where(
              and(
                eq(householdMembers.tenantId, tenantId),
                eq(householdMembers.id, owner.householdMemberId),
                isNull(householdMembers.deletedAt),
              ),
            )
            .limit(1);
          if (member === undefined) return "member_not_found";
          householdMemberId = member.id;
        } else if (owner.kind === "new_member") {
          const [member] = await transaction
            .insert(householdMembers)
            .values({ tenantId, displayName: owner.name })
            .returning({ id: householdMembers.id });
          if (member === undefined) throw new Error("Household member insert returned no row");
          householdMemberId = member.id;
        }

        const added = await transaction
          .insert(accountOwners)
          .values({
            tenantId,
            accountId,
            householdMemberId,
            externalName: owner.kind === "external" ? owner.name : null,
            shareType: "equal",
          })
          .onConflictDoNothing()
          .returning({ id: accountOwners.id });
        return added.length === 0 ? "already_added" : "added";
      });
    },

    /** Removes an owner, but never the account's last household member. */
    async removeOwner(
      tenantId: TenantId,
      accountId: string,
      accountOwnerId: string,
    ): Promise<"removed" | "not_found" | "last_household_owner"> {
      return db.transaction(async (transaction) => {
        // Locks the account, so two removals at once can't leave it without a household member.
        await transaction
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId)))
          .for("update");
        const owners = await transaction
          .select({ id: accountOwners.id, householdMemberId: accountOwners.householdMemberId })
          .from(accountOwners)
          .where(and(eq(accountOwners.tenantId, tenantId), eq(accountOwners.accountId, accountId)));
        if (!owners.some(({ id }) => id === accountOwnerId)) return "not_found";
        const remaining = owners.filter(({ id }) => id !== accountOwnerId);
        if (!remaining.some(({ householdMemberId }) => householdMemberId !== null)) {
          return "last_household_owner";
        }
        await transaction
          .delete(accountOwners)
          .where(and(eq(accountOwners.tenantId, tenantId), eq(accountOwners.id, accountOwnerId)));
        return "removed";
      });
    },
  };
}

export type OwnerRepository = ReturnType<typeof createOwnerRepository>;
