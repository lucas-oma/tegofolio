// SPDX-License-Identifier: AGPL-3.0-only
import {
  InvariantViolationError,
  isInstitutionType,
  type SupervisedInstitution,
  type TenantId,
} from "@tego/core";
import { accounts, institutions, type Database } from "@tego/db";
import { and, eq, isNull, or } from "drizzle-orm";

/** What coverage needs to know about an account. */
export type CoverageAccount = {
  readonly accountId: string;
  readonly name: string;
  readonly institutionId: string | null;
  readonly ownershipCategory: string | null;
};

export type NamedInstitution = SupervisedInstitution & { readonly name: string };

/** Accounts and institutions as coverage needs them, scoped to one household. */
export function createCoverageRepository(db: Database) {
  return {
    async listAccounts(tenantId: TenantId): Promise<CoverageAccount[]> {
      return db
        .select({
          accountId: accounts.id,
          name: accounts.name,
          institutionId: accounts.institutionId,
          ownershipCategory: accounts.ownershipCategory,
        })
        .from(accounts)
        .where(and(eq(accounts.tenantId, tenantId), isNull(accounts.deletedAt)));
    },

    /** Official institutions and the household's own, including removed ones that may still hold money. */
    async listInstitutions(tenantId: TenantId): Promise<NamedInstitution[]> {
      const rows = await db
        .select()
        .from(institutions)
        .where(or(isNull(institutions.tenantId), eq(institutions.tenantId, tenantId)));
      return rows.map(({ id, name, type, packKey, groupKey, jurisdictionCode }) => {
        if (!isInstitutionType(type)) {
          throw new InvariantViolationError("unknown_institution_type", `Unknown institution type: ${type}`);
        }
        return {
          institutionId: id,
          name,
          type,
          packKey: packKey ?? undefined,
          groupKey: groupKey ?? undefined,
          jurisdiction: jurisdictionCode,
        };
      });
    },

    /** Sets (or clears) an account's ownership category. `false` if it isn't the household's. */
    async updateOwnershipCategory(
      tenantId: TenantId,
      accountId: string,
      ownershipCategory: string | null,
    ): Promise<boolean> {
      const rows = await db
        .update(accounts)
        .set({ ownershipCategory })
        .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, accountId), isNull(accounts.deletedAt)))
        .returning({ id: accounts.id });
      return rows.length > 0;
    },
  };
}

export type CoverageRepository = ReturnType<typeof createCoverageRepository>;
