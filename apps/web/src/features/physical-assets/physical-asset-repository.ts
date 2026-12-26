// SPDX-License-Identifier: AGPL-3.0-only
import { PHYSICAL_ASSET_TYPES, type TenantId } from "@tego/core";
import { accounts, auditEvents, holdingsSnapshots, instruments, positions, type Database } from "@tego/db";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

import { insertAccount } from "../accounts/account-repository";
import { insertBalance, type NewBalanceInput } from "../balances/balance-repository";

/** A house, a car, a watch… Its id is the id of the account that holds only it (ADR-0037 §1). */
export type PhysicalAsset = {
  readonly assetId: string;
  readonly positionId: string;
  readonly instrumentId: string;
  readonly name: string;
  readonly instrumentType: string;
  readonly currency: string;
};

export type AssetValue = { readonly asOfDate: string; readonly value: string };

/** Data access for things that are owned but kept at no institution, scoped to one household. */
export function createPhysicalAssetRepository(db: Database) {
  const listAssets = (tenantId: TenantId, assetId?: string): Promise<PhysicalAsset[]> =>
    db
      .select({
        assetId: accounts.id,
        positionId: positions.id,
        instrumentId: instruments.id,
        name: instruments.name,
        instrumentType: instruments.instrumentType,
        currency: instruments.currency,
      })
      .from(positions)
      .innerJoin(accounts, eq(positions.accountId, accounts.id))
      .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
      .where(
        and(
          eq(positions.tenantId, tenantId),
          isNull(positions.deletedAt),
          isNull(positions.closedOn),
          inArray(instruments.instrumentType, PHYSICAL_ASSET_TYPES),
          assetId === undefined ? undefined : eq(accounts.id, assetId),
        ),
      )
      .orderBy(asc(positions.createdAt), asc(positions.id));

  return {
    listAssets: (tenantId: TenantId) => listAssets(tenantId),

    async findAsset(tenantId: TenantId, assetId: string): Promise<PhysicalAsset | undefined> {
      const [asset] = await listAssets(tenantId, assetId);
      return asset;
    },

    /** Every value recorded for an asset, newest first. */
    async listValues(tenantId: TenantId, positionId: string): Promise<AssetValue[]> {
      const rows = await db
        .select({ asOfDate: holdingsSnapshots.asOfDate, value: holdingsSnapshots.principalAmount })
        .from(holdingsSnapshots)
        .where(and(eq(holdingsSnapshots.tenantId, tenantId), eq(holdingsSnapshots.positionId, positionId)))
        .orderBy(desc(holdingsSnapshots.asOfDate));
      return rows.flatMap(({ asOfDate, value }) => (value === null ? [] : [{ asOfDate, value }]));
    },

    /** Creates the asset with its own account, so it can have its own owners. Returns its id. */
    async addAsset(
      tenantId: TenantId,
      input: Omit<NewBalanceInput, "accountId"> & { readonly ownerMemberId: string },
    ): Promise<string> {
      const { ownerMemberId, ...balance } = input;
      return db.transaction(async (transaction) => {
        const accountId = await insertAccount(transaction, tenantId, {
          name: input.name,
          kind: "other",
          institutionId: null,
          ownerMemberId,
        });
        await insertBalance(transaction, tenantId, { ...balance, accountId });
        return accountId;
      });
    },

    async rename(tenantId: TenantId, asset: PhysicalAsset, name: string): Promise<void> {
      await db.transaction(async (transaction) => {
        await transaction
          .update(accounts)
          .set({ name })
          .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, asset.assetId)));
        await transaction
          .update(instruments)
          .set({ name })
          .where(and(eq(instruments.tenantId, tenantId), eq(instruments.id, asset.instrumentId)));
      });
    },

    /** Hides the asset and its account, so it stops counting on every date. The rows stay. */
    async delete(tenantId: TenantId, asset: PhysicalAsset, deletedBy: string): Promise<void> {
      await db.transaction(async (transaction) => {
        const deletedAt = new Date();
        await transaction
          .update(positions)
          .set({ deletedAt })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, asset.positionId)));
        await transaction
          .update(accounts)
          .set({ deletedAt })
          .where(and(eq(accounts.tenantId, tenantId), eq(accounts.id, asset.assetId)));
        await transaction.insert(auditEvents).values({
          tenantId,
          userId: deletedBy,
          action: "position_deleted",
          entityType: "position",
          entityId: asset.positionId,
        });
      });
    },
  };
}

export type PhysicalAssetRepository = ReturnType<typeof createPhysicalAssetRepository>;
