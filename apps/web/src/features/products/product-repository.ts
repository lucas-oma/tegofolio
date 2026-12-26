// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { accounts, instruments, positions, type Database } from "@tego/db";
import { and, eq, isNull, sql } from "drizzle-orm";

/** An open product, as needed to change it. */
export type OpenProduct = {
  readonly positionId: string;
  readonly instrumentType: string;
  readonly accountInstitutionId: string | null;
};

/** Changes to products already added, scoped to one household. */
export function createProductRepository(db: Database) {
  return {
    async findOpenProduct(tenantId: TenantId, positionId: string): Promise<OpenProduct | undefined> {
      const [row] = await db
        .select({
          positionId: positions.id,
          instrumentType: instruments.instrumentType,
          accountInstitutionId: accounts.institutionId,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .innerJoin(accounts, eq(positions.accountId, accounts.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            eq(positions.id, positionId),
            isNull(positions.deletedAt),
            isNull(positions.closedOn),
          ),
        )
        .limit(1);
      return row;
    },

    /** Sets who owes a product; `null` means the account's own institution. */
    async updateIssuer(
      tenantId: TenantId,
      positionId: string,
      issuerInstitutionId: string | null,
    ): Promise<void> {
      await db
        .update(instruments)
        .set({ issuerInstitutionId })
        .where(and(eq(instruments.tenantId, tenantId), instrumentOf(tenantId, positionId)));
    },
  };
}

const instrumentOf = (tenantId: TenantId, positionId: string) =>
  sql`${instruments.id} = (select held.instrument_id from ${positions} as held where held.id = ${positionId} and held.tenant_id = ${tenantId})`;

export type ProductRepository = ReturnType<typeof createProductRepository>;
