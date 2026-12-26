// SPDX-License-Identifier: AGPL-3.0-only
import { PHYSICAL_ASSET_TYPES, type IsoDate, type Money, type TenantId } from "@tego/core";
import {
  accounts,
  activities,
  auditEvents,
  holdingsSnapshots,
  instruments,
  positions,
  type Database,
} from "@tego/db";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";

import { insertAccount } from "../accounts/account-repository";
import { insertBalance, type NewBalanceInput } from "../balances/balance-repository";
import { moveMoney, undoMoneyMovement, type MoneyProduct } from "../balances/money-movement";
import { isNotReversed, reverseActivities } from "../fixed-income/reverse-activities";

/** A house, a car, a watch… Its id is the id of the account that holds only it (ADR-0037 §1). */
export type PhysicalAsset = {
  readonly assetId: string;
  readonly positionId: string;
  readonly instrumentId: string;
  readonly name: string;
  readonly instrumentType: string;
  readonly currency: string;
  readonly openedOn: string;
  /** The country it's counted under, chosen by the person. */
  readonly countryCode: string | null;
  /** Since then it doesn't count; `null` while it's owned. */
  readonly soldOn: string | null;
};

export type AssetSale = {
  readonly activityId: string;
  readonly amount: string;
  /** The product the money went to, if the person said so. */
  readonly moneyProduct: string | null;
};

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Links the money received to the sale. */
const toMoneyKey = (activityId: string): string => `asset_sale:${activityId}`;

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
        openedOn: positions.openedOn,
        countryCode: instruments.countryCode,
        soldOn: positions.closedOn,
      })
      .from(positions)
      .innerJoin(accounts, eq(positions.accountId, accounts.id))
      .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
      .where(
        and(
          eq(positions.tenantId, tenantId),
          isNull(positions.deletedAt),
          inArray(instruments.instrumentType, PHYSICAL_ASSET_TYPES),
          assetId === undefined ? undefined : eq(accounts.id, assetId),
        ),
      )
      .orderBy(asc(positions.createdAt), asc(positions.id));

  const findSaleEntry = async (executor: Database | Transaction, tenantId: TenantId, positionId: string) => {
    const [sale] = await executor
      .select()
      .from(activities)
      .where(
        and(
          eq(activities.tenantId, tenantId),
          eq(activities.positionId, positionId),
          eq(activities.type, "sell"),
          isNull(activities.reversesActivityId),
          isNotReversed(),
        ),
      )
      .limit(1);
    return sale;
  };

  /** Locks the asset, so sending a form twice can't sell it, or undo the sale, twice. */
  const lockSoldOn = async (transaction: Transaction, tenantId: TenantId, positionId: string) => {
    const [position] = await transaction
      .select({ soldOn: positions.closedOn })
      .from(positions)
      .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)))
      .for("update");
    return position?.soldOn ?? null;
  };

  return {
    /** Owned and sold. */
    listAssets: (tenantId: TenantId) => listAssets(tenantId),

    async findAsset(tenantId: TenantId, assetId: string): Promise<PhysicalAsset | undefined> {
      const [asset] = await listAssets(tenantId, assetId);
      return asset;
    },

    /** The sale in force of an asset. */
    async findSale(tenantId: TenantId, positionId: string): Promise<AssetSale | undefined> {
      const sale = await findSaleEntry(db, tenantId, positionId);
      if (sale === undefined) return undefined;
      const [money] = await db
        .select({ name: instruments.name })
        .from(activities)
        .innerJoin(positions, eq(activities.positionId, positions.id))
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(and(eq(activities.tenantId, tenantId), eq(activities.idempotencyKey, toMoneyKey(sale.id))))
        .limit(1);
      return { activityId: sale.id, amount: sale.amount, moneyProduct: money?.name ?? null };
    },

    /**
     * Records the sale: the asset stops counting from that day, and its earlier values stay. The money
     * arrives in `product`, if given. `false` if it was already sold.
     */
    async sell(
      tenantId: TenantId,
      asset: PhysicalAsset,
      sale: {
        readonly soldOn: IsoDate;
        readonly amount: Money;
        readonly product: MoneyProduct | undefined;
        readonly createdBy: string;
      },
    ): Promise<boolean> {
      const { soldOn, amount, product, createdBy } = sale;
      return db.transaction(async (transaction) => {
        if ((await lockSoldOn(transaction, tenantId, asset.positionId)) !== null) return false;
        const id = uuidv7();
        await transaction.insert(activities).values({
          id,
          tenantId,
          accountId: asset.assetId,
          positionId: asset.positionId,
          type: "sell",
          activityDate: soldOn,
          quantity: "1",
          amount: amount.amount.toFixed(),
          currency: amount.currency,
          createdBy,
        });
        if (product !== undefined && !amount.amount.isZero()) {
          const movement = { key: toMoneyKey(id), type: "deposit", product, date: soldOn, amount } as const;
          await moveMoney(transaction, tenantId, movement, { createdBy });
        }
        await transaction
          .update(positions)
          .set({ closedOn: soldOn })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, asset.positionId)));
        return true;
      });
    },

    /** Undoes the sale: the asset counts again, and the money it brought goes back unless it was spent. */
    async undoSale(
      tenantId: TenantId,
      asset: PhysicalAsset,
      reversal: { readonly reversedOn: IsoDate; readonly createdBy: string },
    ): Promise<"undone" | "not_sold" | "money_already_spent"> {
      return db.transaction(async (transaction) => {
        await lockSoldOn(transaction, tenantId, asset.positionId);
        const sale = await findSaleEntry(transaction, tenantId, asset.positionId);
        if (sale === undefined) return "not_sold";
        const undo = { ...reversal, whenSpent: "refuse" } as const;
        if (!(await undoMoneyMovement(transaction, tenantId, toMoneyKey(sale.id), undo))) {
          return "money_already_spent";
        }
        await reverseActivities(transaction, tenantId, [sale], reversal);
        await transaction
          .update(positions)
          .set({ closedOn: null })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, asset.positionId)));
        return "undone";
      });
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
