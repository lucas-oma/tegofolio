// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type InstrumentType, type IsoDate, type TenantId } from "@tego/core";
import {
  accounts,
  activities,
  holdingsSnapshots,
  institutions,
  instruments,
  positions,
  prices,
  type Database,
} from "@tego/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";

import { moveMoney, undoMoneyMovement, type MoneyMovement } from "../balances/money-movement";
import { reverseActivities } from "../fixed-income/reverse-activities";
import { loadUnitHistories, type UnitHistory } from "./unit-history";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A share, fund or coin the household holds in units. */
export type Investment = {
  readonly positionId: string;
  readonly instrumentId: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly institutionName: string | null;
  readonly instrumentType: string;
  readonly aliasKey: string | null;
  readonly aliasJurisdictionCode: string | null;
  readonly name: string;
  readonly symbol: string | null;
  /** Where its prices come from; `null` if they're typed. */
  readonly priceSource: string | null;
  /** The country it's counted under, chosen by the person. */
  readonly countryCode: string | null;
  readonly history: UnitHistory;
};

export type NewInvestment = {
  readonly accountId: string;
  readonly instrumentType: InstrumentType;
  readonly alias: { readonly key: string; readonly jurisdictionCode: string } | null;
  readonly name: string;
  readonly symbol: string | null;
  readonly currency: CurrencyCode;
  readonly date: IsoDate;
  /** Decimal strings, never floats. */
  readonly quantity: string;
  readonly cost: string | null;
  readonly price: { readonly date: IsoDate; readonly amount: string } | null;
};

/** An entry for the ledger. For a split, `quantity` is its ratio and `amount` is zero. */
export type NewInvestmentEntry = {
  readonly type: "buy" | "sell" | "split" | "dividend" | "fee";
  readonly date: IsoDate;
  readonly quantity: string | null;
  readonly amount: string;
  readonly fee: string | null;
};

/** An entry as it was recorded, with the product its money came from or went to. */
export type StoredInvestmentEntry = Omit<NewInvestmentEntry, "type" | "date"> & {
  readonly activityId: string;
  readonly positionId: string | null;
  readonly type: string;
  readonly date: string;
  readonly moneyPositionId: string | null;
};

/** Links the money that moved in another product to the entry that moved it. */
const toMoneyKey = (activityId: string): string => `investment_entry:${activityId}`;

async function findInvestment(
  executor: Database | Transaction,
  tenantId: TenantId,
  positionId: string,
): Promise<Investment | undefined> {
  const [row] = await executor
    .select({
      positionId: positions.id,
      instrumentId: instruments.id,
      accountId: accounts.id,
      accountName: accounts.name,
      institutionName: institutions.name,
      instrumentType: instruments.instrumentType,
      aliasKey: instruments.aliasKey,
      aliasJurisdictionCode: instruments.aliasJurisdictionCode,
      name: instruments.name,
      symbol: instruments.symbol,
      priceSource: instruments.priceSource,
      countryCode: instruments.countryCode,
    })
    .from(positions)
    .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
    .innerJoin(accounts, eq(positions.accountId, accounts.id))
    .leftJoin(institutions, eq(accounts.institutionId, institutions.id))
    .where(
      and(
        eq(positions.tenantId, tenantId),
        eq(positions.id, positionId),
        isNull(positions.deletedAt),
        isNull(positions.closedOn),
        eq(instruments.valuationMode, "market_price"),
      ),
    )
    .limit(1);
  if (row === undefined) return undefined;
  const history = (await loadUnitHistories(executor, tenantId, [positionId])).get(positionId);
  return history === undefined ? undefined : { ...row, history };
}

/** Writes on one investment, inside the transaction that has it locked. */
function createInvestmentLedger(
  transaction: Transaction,
  tenantId: TenantId,
  { positionId, accountId, instrumentId, history: { currency } }: Investment,
) {
  return {
    /**
     * Adds an entry and moves its money in the product it came from or went to, if given. Returns its id, or
     * `undefined`, writing nothing, if that product doesn't have enough.
     */
    async addEntry(
      entry: NewInvestmentEntry,
      createdBy: string,
      options: {
        readonly money: Pick<MoneyMovement, "type" | "product" | "amount"> | undefined;
        readonly idempotencyKey: string | undefined;
      },
    ): Promise<string | undefined> {
      const { money, idempotencyKey } = options;
      const id = uuidv7();
      if (money !== undefined) {
        const movement = { ...money, key: toMoneyKey(id), date: entry.date };
        if (!(await moveMoney(transaction, tenantId, movement, { createdBy }))) return undefined;
      }
      await transaction.insert(activities).values({
        id,
        tenantId,
        accountId,
        positionId,
        type: entry.type,
        activityDate: entry.date,
        quantity: entry.quantity,
        amount: entry.amount,
        feeAmount: entry.fee,
        currency,
        createdBy,
        idempotencyKey: idempotencyKey ?? null,
      });
      return id;
    },

    /**
     * The household's entry recorded with a key, on any investment. Until the transaction ends, others that
     * use the same key wait, so the same request twice at once records one entry.
     */
    async findEntryByKey(idempotencyKey: string): Promise<StoredInvestmentEntry | undefined> {
      await transaction.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`${tenantId}:${idempotencyKey}`}, 0))`,
      );
      const findByKey = async (key: string) => {
        const [row] = await transaction
          .select()
          .from(activities)
          .where(and(eq(activities.tenantId, tenantId), eq(activities.idempotencyKey, key)))
          .limit(1);
        return row;
      };
      const entry = await findByKey(idempotencyKey);
      if (entry === undefined) return undefined;
      const money = await findByKey(toMoneyKey(entry.id));
      return {
        activityId: entry.id,
        positionId: entry.positionId,
        type: entry.type,
        date: entry.activityDate,
        quantity: entry.quantity,
        amount: entry.amount,
        fee: entry.feeAmount,
        moneyPositionId: money?.positionId ?? null,
      };
    },

    /**
     * Appends a reversal; the entry stays in the ledger. Its money goes back too: returns `false`, writing
     * nothing, if it was spent since.
     */
    async undoEntry(
      activityId: string,
      reversal: { readonly reversedOn: IsoDate; readonly createdBy: string },
    ): Promise<boolean> {
      const undo = { ...reversal, whenSpent: "refuse" } as const;
      if (!(await undoMoneyMovement(transaction, tenantId, toMoneyKey(activityId), undo))) return false;
      const entries = await transaction
        .select()
        .from(activities)
        .where(
          and(
            eq(activities.tenantId, tenantId),
            eq(activities.positionId, positionId),
            eq(activities.id, activityId),
          ),
        );
      await reverseActivities(transaction, tenantId, entries, reversal);
      return true;
    },

    /** Units entered by hand; a second time on the same date replaces the first. */
    async setUnits(units: {
      readonly date: IsoDate;
      readonly quantity: string;
      readonly cost: string | null;
    }) {
      const { date: asOfDate, quantity, cost: principalAmount } = units;
      await transaction
        .insert(holdingsSnapshots)
        .values({ tenantId, positionId, currency, asOfDate, quantity, principalAmount })
        .onConflictDoUpdate({
          target: [holdingsSnapshots.positionId, holdingsSnapshots.asOfDate],
          set: { quantity, principalAmount },
        });
    },

    /** A price typed by the household; a second one on the same date replaces the first. */
    async setPrice(price: { readonly date: IsoDate; readonly amount: string }): Promise<void> {
      await insertPrice(transaction, tenantId, { instrumentId, currency, price });
    },

    /** Follows a source's prices from now on; `null` goes back to typing them. */
    async setPriceSource(
      following: { readonly source: string; readonly symbol: string; readonly checkedOn: IsoDate } | null,
    ): Promise<void> {
      await transaction
        .update(instruments)
        .set(
          following === null
            ? { priceSource: null, priceCheckedOn: null }
            : {
                priceSource: following.source,
                symbol: following.symbol,
                priceCheckedOn: following.checkedOn,
              },
        )
        .where(and(eq(instruments.tenantId, tenantId), eq(instruments.id, instrumentId)));
    },
  };
}

export type InvestmentLedger = ReturnType<typeof createInvestmentLedger>;

async function insertPrice(
  transaction: Transaction,
  tenantId: TenantId,
  input: {
    readonly instrumentId: string;
    readonly currency: CurrencyCode;
    readonly price: { readonly date: IsoDate; readonly amount: string };
  },
): Promise<void> {
  const { instrumentId, currency, price } = input;
  await transaction
    .insert(prices)
    .values({
      origin: "manual",
      source: "manual",
      tenantId,
      instrumentId,
      currency,
      priceDate: price.date,
      price: price.amount,
    })
    .onConflictDoUpdate({
      target: [prices.instrumentId, prices.priceDate],
      set: { price: price.amount },
    });
}

/** Shares, funds and coins held in units, scoped to one household. */
export function createInvestmentRepository(db: Database) {
  return {
    /** Every investment still open, with its history. */
    async listInvestments(tenantId: TenantId) {
      const rows = await db
        .select({
          positionId: positions.id,
          accountId: positions.accountId,
          name: instruments.name,
          symbol: instruments.symbol,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            isNull(positions.deletedAt),
            isNull(positions.closedOn),
            eq(instruments.valuationMode, "market_price"),
          ),
        );
      const histories = await loadUnitHistories(
        db,
        tenantId,
        rows.map(({ positionId }) => positionId),
      );
      return rows.flatMap((row) => {
        const history = histories.get(row.positionId);
        return history === undefined ? [] : [{ ...row, history }];
      });
    },

    findInvestment: (tenantId: TenantId, positionId: string) => findInvestment(db, tenantId, positionId),

    /** The product each entry's money came from or went to, by the entry's id. */
    async listMoneyProducts(
      tenantId: TenantId,
      activityIds: readonly string[],
    ): Promise<ReadonlyMap<string, string>> {
      if (activityIds.length === 0) return new Map();
      const rows = await db
        .select({ key: activities.idempotencyKey, name: instruments.name })
        .from(activities)
        .innerJoin(positions, eq(activities.positionId, positions.id))
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(
            eq(activities.tenantId, tenantId),
            inArray(activities.idempotencyKey, activityIds.map(toMoneyKey)),
          ),
        );
      const nameByKey = new Map(rows.map(({ key, name }) => [key, name]));
      return new Map(
        activityIds.flatMap((id) => {
          const name = nameByKey.get(toMoneyKey(id));
          return name === undefined ? [] : [[id, name] as const];
        }),
      );
    },

    /** Creates the product with the units held and, if given, its price. The account must be the household's. */
    async addInvestment(tenantId: TenantId, input: NewInvestment): Promise<string> {
      return db.transaction(async (transaction) => {
        const [instrument] = await transaction
          .insert(instruments)
          .values({
            tenantId,
            instrumentType: input.instrumentType,
            aliasKey: input.alias?.key ?? null,
            aliasJurisdictionCode: input.alias?.jurisdictionCode ?? null,
            name: input.name,
            symbol: input.symbol,
            currency: input.currency,
            valuationMode: "market_price",
          })
          .returning({ id: instruments.id });
        if (instrument === undefined) throw new Error("Instrument insert returned no row");
        const [position] = await transaction
          .insert(positions)
          .values({
            tenantId,
            accountId: input.accountId,
            instrumentId: instrument.id,
            openedOn: input.date,
          })
          .returning({ id: positions.id });
        if (position === undefined) throw new Error("Position insert returned no row");
        await transaction.insert(holdingsSnapshots).values({
          tenantId,
          positionId: position.id,
          asOfDate: input.date,
          quantity: input.quantity,
          principalAmount: input.cost,
          currency: input.currency,
        });
        if (input.price !== null) {
          await insertPrice(transaction, tenantId, {
            instrumentId: instrument.id,
            currency: input.currency,
            price: input.price,
          });
        }
        return position.id;
      });
    },

    /**
     * Runs `change` with the investment locked, so two sales at once can't both use the same units. Nothing is
     * looked up outside the household: `undefined` if it isn't its investment.
     */
    async changeInvestment<T>(
      tenantId: TenantId,
      positionId: string,
      change: (investment: Investment, ledger: InvestmentLedger) => Promise<T>,
    ): Promise<T | undefined> {
      return db.transaction(async (transaction) => {
        await transaction
          .select({ id: positions.id })
          .from(positions)
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)))
          .for("update");
        const investment = await findInvestment(transaction, tenantId, positionId);
        if (investment === undefined) return undefined;
        return change(investment, createInvestmentLedger(transaction, tenantId, investment));
      });
    },
  };
}

export type InvestmentRepository = ReturnType<typeof createInvestmentRepository>;
