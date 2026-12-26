// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate, type TenantId } from "@tego/core";
import { accounts, activities, auditEvents, instruments, positions, type Database } from "@tego/db";
import { and, eq, isNull, sql } from "drizzle-orm";

/** An open product, as needed to change it. */
export type OpenProduct = {
  readonly positionId: string;
  readonly instrumentType: string;
  readonly accountInstitutionId: string | null;
};

/** What already happened to a product, which decides what can still be changed (ADR-0031). */
export type ProductHistory = {
  /** Payments, or anything else recorded on it and not undone. */
  readonly hasEntries: boolean;
  /** Another deposit goes on with its money. */
  readonly isRenewed: boolean;
  /** It goes on with another deposit's money. */
  readonly isRenewal: boolean;
  /** It moved from or to another institution. */
  readonly isMoved: boolean;
  /** A confirmed failure closed or opened it. */
  readonly isPartOfSettlement: boolean;
};

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** What already happened to a product; `undefined` if it isn't the household's. */
export async function findProductHistory(
  executor: Database | Transaction,
  tenantId: TenantId,
  positionId: string,
): Promise<ProductHistory | undefined> {
  const [row] = await executor
    .select({
      hasEntries: sql<boolean>`exists (select 1 from ${activities} as entry where entry.position_id = ${positions.id} and entry.reverses_activity_id is null and not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = entry.id))`,
      isRenewed: sql<boolean>`exists (select 1 from ${positions} as renewal where renewal.rollover_of_position_id = ${positions.id} and renewal.deleted_at is null)`,
      isRenewal: sql<boolean>`${positions.rolloverOfPositionId} is not null`,
      isMoved: sql<boolean>`${positions.transferredFromPositionId} is not null or exists (select 1 from ${positions} as moved where moved.transferred_from_position_id = ${positions.id} and moved.deleted_at is null)`,
      isPartOfSettlement: sql<boolean>`${positions.closedBySettlementId} is not null or ${positions.openedBySettlementId} is not null`,
    })
    .from(positions)
    // With a join, columns are written with their table's name, which the subqueries need.
    .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
    .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId), isNull(positions.deletedAt)))
    .limit(1);
  return row;
}

/** Changes to products already added, scoped to one household. */
export function createProductRepository(db: Database) {
  return {
    findHistory: (tenantId: TenantId, positionId: string) => findProductHistory(db, tenantId, positionId),

    /** The account a product is in, even if it's closed. */
    async findAccountId(tenantId: TenantId, positionId: string): Promise<string | undefined> {
      const [row] = await db
        .select({ accountId: positions.accountId })
        .from(positions)
        .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)))
        .limit(1);
      return row?.accountId;
    },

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

    /** `false` if the product isn't the household's. */
    async updateCountry(
      tenantId: TenantId,
      positionId: string,
      countryCode: string | null,
    ): Promise<boolean> {
      const rows = await db
        .update(instruments)
        .set({ countryCode })
        .where(
          and(
            eq(instruments.tenantId, tenantId),
            isNull(instruments.deletedAt),
            instrumentOf(tenantId, positionId),
          ),
        )
        .returning({ id: instruments.id });
      return rows.length > 0;
    },

    /** `false` if the product isn't the household's. */
    async rename(tenantId: TenantId, positionId: string, name: string): Promise<boolean> {
      const rows = await db
        .update(instruments)
        .set({ name })
        .where(
          and(
            eq(instruments.tenantId, tenantId),
            isNull(instruments.deletedAt),
            instrumentOf(tenantId, positionId),
          ),
        )
        .returning({ id: instruments.id });
      return rows.length > 0;
    },

    /** Replaces a deposit's terms and the dates taken from them. */
    async correctTerms(
      tenantId: TenantId,
      positionId: string,
      input: {
        /** Stored terms (`schemaVersion: 1`), already validated. */
        readonly terms: Record<string, unknown>;
        readonly startDate: IsoDate;
        readonly maturityDate: IsoDate;
        readonly correctedBy: string;
      },
    ): Promise<void> {
      const { terms, startDate, maturityDate, correctedBy } = input;
      await db.transaction(async (transaction) => {
        await transaction
          .update(instruments)
          .set({ terms, startDate, maturityDate })
          .where(and(eq(instruments.tenantId, tenantId), instrumentOf(tenantId, positionId)));
        await transaction
          .update(positions)
          .set({ openedOn: startDate })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)));
        await transaction.insert(auditEvents).values({
          tenantId,
          userId: correctedBy,
          action: "position_terms_corrected",
          entityType: "position",
          entityId: positionId,
        });
      });
    },

    /**
     * Hides a product, so it stops counting on every date; its rows stay. Returns its history instead, changing
     * nothing, when `canDelete` says no, and `undefined` if it isn't the household's.
     */
    async deleteProduct(
      tenantId: TenantId,
      positionId: string,
      deletedBy: string,
      canDelete: (history: ProductHistory) => boolean,
    ): Promise<"deleted" | ProductHistory | undefined> {
      return db.transaction(async (transaction) => {
        const [position] = await transaction
          .select({ instrumentId: positions.instrumentId })
          .from(positions)
          .where(
            and(eq(positions.tenantId, tenantId), eq(positions.id, positionId), isNull(positions.deletedAt)),
          )
          .for("update");
        const history = await findProductHistory(transaction, tenantId, positionId);
        if (position === undefined || history === undefined) return undefined;
        if (!canDelete(history)) return history;
        const deletedAt = new Date();
        await transaction
          .update(positions)
          .set({ deletedAt })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)));
        await transaction
          .update(instruments)
          .set({ deletedAt })
          .where(and(eq(instruments.tenantId, tenantId), eq(instruments.id, position.instrumentId)));
        await transaction.insert(auditEvents).values({
          tenantId,
          userId: deletedBy,
          action: "position_deleted",
          entityType: "position",
          entityId: positionId,
        });
        return "deleted";
      });
    },
  };
}

const instrumentOf = (tenantId: TenantId, positionId: string) =>
  sql`${instruments.id} = (select held.instrument_id from ${positions} as held where held.id = ${positionId} and held.tenant_id = ${tenantId})`;

export type ProductRepository = ReturnType<typeof createProductRepository>;
