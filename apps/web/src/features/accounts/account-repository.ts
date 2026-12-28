// SPDX-License-Identifier: AGPL-3.0-only
import { PHYSICAL_ASSET_TYPES, type AccountKind, type TenantId } from "@tego/core";
import {
  accountOwners,
  accounts,
  auditEvents,
  goalAccounts,
  householdMembers,
  householdSchemeAssignments,
  institutions,
  instruments,
  positions,
  type Database,
} from "@tego/db";
import { and, asc, eq, inArray, isNull, notExists } from "drizzle-orm";

/** An account as listed to its household. */
export type AccountSummary = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly trackingMode: string;
  readonly institution: {
    readonly id: string;
    readonly name: string;
    readonly jurisdictionCode: string;
  } | null;
};

/** A new account and the member who owns it. */
export type NewAccount = {
  readonly name: string;
  readonly kind: AccountKind;
  readonly institutionId: string | null;
  readonly ownerMemberId: string;
};

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Creates an account owned by one member, inside the caller's transaction. */
export async function insertAccount(
  transaction: Transaction,
  tenantId: TenantId,
  input: NewAccount,
): Promise<string> {
  const [account] = await transaction
    .insert(accounts)
    .values({
      tenantId,
      name: input.name,
      kind: input.kind,
      institutionId: input.institutionId,
      trackingMode: "holdings",
    })
    .returning({ id: accounts.id });
  if (account === undefined) throw new Error("Account insert returned no row");
  await transaction.insert(accountOwners).values({
    tenantId,
    accountId: account.id,
    householdMemberId: input.ownerMemberId,
    shareType: "equal",
  });
  return account.id;
}

/** Account data access, scoped to one household. */
export function createAccountRepository(db: Database) {
  return {
    /** The household member linked to a user, created on first use (members predating sign-up hooks). */
    async findOrCreateMemberForUser(
      tenantId: TenantId,
      user: { readonly id: string; readonly name: string },
    ): Promise<string> {
      const [existing] = await db
        .select({ id: householdMembers.id })
        .from(householdMembers)
        .where(and(eq(householdMembers.tenantId, tenantId), eq(householdMembers.userId, user.id)))
        .limit(1);
      if (existing !== undefined) return existing.id;
      const [created] = await db
        .insert(householdMembers)
        .values({ tenantId, displayName: user.name, userId: user.id })
        .onConflictDoNothing()
        .returning({ id: householdMembers.id });
      if (created !== undefined) return created.id;
      return this.findOrCreateMemberForUser(tenantId, user);
    },

    /** Creates an account owned by one member, in a single transaction. */
    async createAccount(tenantId: TenantId, input: NewAccount): Promise<string> {
      return db.transaction((transaction) => insertAccount(transaction, tenantId, input));
    },

    /** The household's accounts, without the ones that only hold a house, a car… (ADR-0037 §1). */
    async listAccounts(tenantId: TenantId): Promise<AccountSummary[]> {
      const rows = await db
        .select({ account: accounts, institution: institutions })
        .from(accounts)
        .leftJoin(institutions, eq(accounts.institutionId, institutions.id))
        .where(
          and(
            eq(accounts.tenantId, tenantId),
            isNull(accounts.deletedAt),
            notExists(
              db
                .select({ id: positions.id })
                .from(positions)
                .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
                .where(
                  and(
                    eq(positions.accountId, accounts.id),
                    inArray(instruments.instrumentType, PHYSICAL_ASSET_TYPES),
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(accounts.createdAt));
      return rows.map(({ account, institution }) => ({
        id: account.id,
        name: account.name,
        kind: account.kind,
        trackingMode: account.trackingMode,
        institution:
          institution === null
            ? null
            : { id: institution.id, name: institution.name, jurisdictionCode: institution.jurisdictionCode },
      }));
    },

    /** `false` if it isn't the household's. */
    async renameAccount(tenantId: TenantId, accountId: string, name: string): Promise<boolean> {
      const rows = await db
        .update(accounts)
        .set({ name })
        .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId), isNull(accounts.deletedAt)))
        .returning({ id: accounts.id });
      return rows.length > 0;
    },

    /**
     * Hides an account with no products, not even closed ones, and takes it out of the household's own
     * coverage and goals. Its row stays.
     */
    async deleteAccount(
      tenantId: TenantId,
      accountId: string,
      deletedBy: string,
    ): Promise<"deleted" | "account_not_found" | "account_has_products"> {
      return db.transaction(async (transaction) => {
        const [account] = await transaction
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId), isNull(accounts.deletedAt)))
          .for("update");
        if (account === undefined) return "account_not_found";
        const held = await transaction
          .select({ id: positions.id })
          .from(positions)
          .where(
            and(
              eq(positions.tenantId, tenantId),
              eq(positions.accountId, accountId),
              isNull(positions.deletedAt),
            ),
          )
          .limit(1);
        if (held.length > 0) return "account_has_products";
        await transaction
          .update(accounts)
          .set({ deletedAt: new Date() })
          .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId)));
        await transaction
          .delete(householdSchemeAssignments)
          .where(
            and(
              eq(householdSchemeAssignments.tenantId, tenantId),
              eq(householdSchemeAssignments.accountId, accountId),
            ),
          );
        await transaction
          .delete(goalAccounts)
          .where(and(eq(goalAccounts.tenantId, tenantId), eq(goalAccounts.accountId, accountId)));
        await transaction.insert(auditEvents).values({
          tenantId,
          userId: deletedBy,
          action: "account_deleted",
          entityType: "account",
          entityId: accountId,
        });
        return "deleted";
      });
    },

    async findAccount(tenantId: TenantId, accountId: string): Promise<AccountSummary | undefined> {
      const all = await this.listAccounts(tenantId);
      return all.find((account) => account.id === accountId);
    },
  };
}

export type AccountRepository = ReturnType<typeof createAccountRepository>;
