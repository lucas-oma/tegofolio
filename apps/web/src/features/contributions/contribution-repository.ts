// SPDX-License-Identifier: AGPL-3.0-only
import {
  Decimal,
  parseCurrencyCode,
  parseIsoDate,
  type CurrencyCode,
  type IsoDate,
  type TenantId,
} from "@tego/core";
import { accounts, contributions, householdMembers, type Database } from "@tego/db";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";

import { type ContributionInput } from "./contribution-schemas";

export type PlanAccount = { readonly id: string; readonly name: string; readonly planType: string };

export type ContributionMember = {
  readonly id: string;
  readonly name: string;
  readonly birthYear: number | undefined;
};

export type StoredContribution = {
  readonly id: string;
  readonly accountId: string;
  readonly householdMemberId: string;
  readonly contributedOn: IsoDate;
  readonly limitYear: number;
  readonly amount: Decimal;
  readonly currency: CurrencyCode;
  readonly note: string | undefined;
};

/** Accounts with a yearly limit and what was put in them, scoped to one household. */
export function createContributionRepository(db: Database) {
  const ownAccount = (tenantId: TenantId, accountId: string) =>
    and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId), isNull(accounts.deletedAt));
  const ownMember = (tenantId: TenantId, memberId: string) =>
    and(
      eq(householdMembers.tenantId, tenantId),
      eq(householdMembers.id, memberId),
      isNull(householdMembers.deletedAt),
    );
  return {
    /** Accounts that have a plan type. */
    async listPlanAccounts(tenantId: TenantId): Promise<PlanAccount[]> {
      const rows = await db
        .select({ id: accounts.id, name: accounts.name, planType: accounts.planType })
        .from(accounts)
        .where(and(eq(accounts.tenantId, tenantId), isNull(accounts.deletedAt), isNotNull(accounts.planType)))
        .orderBy(asc(accounts.createdAt), asc(accounts.id));
      return rows.flatMap(({ planType, ...account }) =>
        planType === null ? [] : [{ ...account, planType }],
      );
    },

    /** `false` if the account isn't the household's. */
    async setPlanType(tenantId: TenantId, accountId: string, planType: string | null): Promise<boolean> {
      const rows = await db
        .update(accounts)
        .set({ planType })
        .where(ownAccount(tenantId, accountId))
        .returning({ id: accounts.id });
      return rows.length > 0;
    },

    async listMembers(tenantId: TenantId): Promise<ContributionMember[]> {
      const rows = await db
        .select({
          id: householdMembers.id,
          name: householdMembers.displayName,
          birthYear: householdMembers.birthYear,
        })
        .from(householdMembers)
        .where(and(eq(householdMembers.tenantId, tenantId), isNull(householdMembers.deletedAt)))
        .orderBy(asc(householdMembers.createdAt), asc(householdMembers.id));
      return rows.map(({ birthYear, ...member }) => ({ ...member, birthYear: birthYear ?? undefined }));
    },

    /** `false` if the person isn't in the household. */
    async setBirthYear(tenantId: TenantId, memberId: string, birthYear: number | null): Promise<boolean> {
      const rows = await db
        .update(householdMembers)
        .set({ birthYear })
        .where(ownMember(tenantId, memberId))
        .returning({ id: householdMembers.id });
      return rows.length > 0;
    },

    /** What counts for a year, latest first. */
    async listContributions(tenantId: TenantId, limitYear: number): Promise<StoredContribution[]> {
      const rows = await db
        .select()
        .from(contributions)
        .where(and(eq(contributions.tenantId, tenantId), eq(contributions.limitYear, limitYear)))
        .orderBy(desc(contributions.contributedOn), desc(contributions.createdAt), desc(contributions.id));
      return rows.map((row) => {
        const currency = parseCurrencyCode(row.currency);
        const contributedOn = parseIsoDate(row.contributedOn);
        if (!currency.ok || !contributedOn.ok) throw new Error(`Contribution ${row.id} can't be read`);
        return {
          id: row.id,
          accountId: row.accountId,
          householdMemberId: row.householdMemberId,
          contributedOn: contributedOn.value,
          limitYear: row.limitYear,
          amount: new Decimal(row.amount),
          currency: currency.value,
          note: row.note ?? undefined,
        };
      });
    },

    async addContribution(
      tenantId: TenantId,
      { note, ...input }: ContributionInput,
      currency: CurrencyCode,
    ): Promise<"added" | "account_not_found" | "not_found"> {
      return db.transaction(async (transaction) => {
        // Locked, so neither can be deleted in between.
        const [account] = await transaction
          .select({ id: accounts.id })
          .from(accounts)
          .where(ownAccount(tenantId, input.accountId))
          .for("share");
        if (account === undefined) return "account_not_found";
        const [member] = await transaction
          .select({ id: householdMembers.id })
          .from(householdMembers)
          .where(ownMember(tenantId, input.householdMemberId))
          .for("share");
        if (member === undefined) return "not_found";
        await transaction.insert(contributions).values({ ...input, tenantId, currency, note: note ?? null });
        return "added";
      });
    },

    /** `false` if it isn't the household's. */
    async deleteContribution(tenantId: TenantId, contributionId: string): Promise<boolean> {
      const rows = await db
        .delete(contributions)
        .where(and(eq(contributions.tenantId, tenantId), eq(contributions.id, contributionId)))
        .returning({ id: contributions.id });
      return rows.length > 0;
    },
  };
}

export type ContributionRepository = ReturnType<typeof createContributionRepository>;
