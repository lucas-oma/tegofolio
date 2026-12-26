// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, type IsoDate, type Money, type TenantId } from "@tego/core";
import { activities, holdingsSnapshots, positions, type Database } from "@tego/db";
import { and, asc, eq } from "drizzle-orm";

import { reverseActivities } from "../fixed-income/reverse-activities";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Marks a movement that also changed its product's balance. */
const BALANCE_UPDATED = "balance_updated";

/** A product whose balance is recorded, not calculated from terms. */
export type MoneyProduct = { readonly positionId: string; readonly accountId: string };

export type MoneyMovement = {
  /** Links it to what caused it: a payment, a purchase… */
  readonly key: string;
  readonly type: "deposit" | "withdrawal";
  readonly product: MoneyProduct;
  readonly date: IsoDate;
  readonly amount: Money;
};

/**
 * Balances of a product, oldest first, and whether a movement produced them. Dates of movements undone since
 * count too: the balance they left isn't one the household typed.
 */
async function listBalances(transaction: Transaction, tenantId: TenantId, positionId: string) {
  await transaction
    .select({ id: positions.id })
    .from(positions)
    .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)))
    .for("update");
  const movements = await transaction
    .select({ date: activities.activityDate })
    .from(activities)
    .where(
      and(
        eq(activities.tenantId, tenantId),
        eq(activities.positionId, positionId),
        eq(activities.note, BALANCE_UPDATED),
      ),
    );
  const dates = new Set(movements.map(({ date }) => date));
  const snapshots = await transaction
    .select()
    .from(holdingsSnapshots)
    .where(and(eq(holdingsSnapshots.tenantId, tenantId), eq(holdingsSnapshots.positionId, positionId)))
    .orderBy(asc(holdingsSnapshots.asOfDate));
  return snapshots.map(({ id, asOfDate, principalAmount }) => ({
    id,
    asOfDate,
    amount: new Decimal(principalAmount ?? "0"),
    isFromMovement: dates.has(asOfDate),
  }));
}

type Balance = Awaited<ReturnType<typeof listBalances>>[number];

/** The first balances of `later`, up to the first one the household typed: that one already includes the money. */
function takeUntilTyped(later: readonly Balance[]): readonly Balance[] {
  const end = later.findIndex(({ isFromMovement }) => !isFromMovement);
  return end === -1 ? later : later.slice(0, end);
}

async function setAmount(transaction: Transaction, tenantId: TenantId, id: string, amount: Decimal) {
  await transaction
    .update(holdingsSnapshots)
    .set({ principalAmount: amount.toFixed() })
    .where(and(eq(holdingsSnapshots.tenantId, tenantId), eq(holdingsSnapshots.id, id)));
}

/**
 * Records money that arrives in a product or leaves it, and changes its balance from that day on. A balance
 * the household typed for a later day already includes it, so it isn't touched. Returns `false`, writing
 * nothing, if there isn't enough money to take.
 */
export async function moveMoney(
  transaction: Transaction,
  tenantId: TenantId,
  { key, type, product, date, amount }: MoneyMovement,
  options: { readonly createdBy: string; readonly isValuedFromTerms?: boolean },
): Promise<boolean> {
  const { positionId } = product;
  const balances =
    options.isValuedFromTerms === true ? [] : await listBalances(transaction, tenantId, positionId);
  const later = balances.filter(({ asOfDate }) => asOfDate > date);
  const isIncluded = options.isValuedFromTerms === true || later[0]?.isFromMovement === false;
  if (!isIncluded) {
    const change = type === "deposit" ? amount.amount : amount.amount.negated();
    const previous = balances.findLast(({ asOfDate }) => asOfDate <= date);
    const updated = (previous?.amount ?? new Decimal(0)).plus(change);
    const changed = takeUntilTyped(later).map((balance) => ({
      id: balance.id,
      amount: balance.amount.plus(change),
    }));
    if ([updated, ...changed.map((balance) => balance.amount)].some((value) => value.isNegative())) {
      return false;
    }
    if (previous?.asOfDate === date) {
      await setAmount(transaction, tenantId, previous.id, updated);
    } else {
      await transaction.insert(holdingsSnapshots).values({
        tenantId,
        positionId,
        asOfDate: date,
        principalAmount: updated.toFixed(),
        currency: amount.currency,
      });
    }
    for (const balance of changed) await setAmount(transaction, tenantId, balance.id, balance.amount);
  }
  await transaction.insert(activities).values({
    tenantId,
    ...product,
    type,
    activityDate: date,
    amount: amount.amount.toFixed(),
    currency: amount.currency,
    idempotencyKey: key,
    note: isIncluded ? null : BALANCE_UPDATED,
    createdBy: options.createdBy,
  });
  return true;
}

/**
 * Undoes a movement: a reversal in the ledger, and the balances it changed without it. If money that arrived
 * was spent since, `whenSpent` says whether to stop, writing nothing and returning `false`, or to leave zero.
 */
export async function undoMoneyMovement(
  transaction: Transaction,
  tenantId: TenantId,
  key: string,
  options: {
    readonly reversedOn: IsoDate;
    readonly createdBy: string;
    readonly whenSpent: "refuse" | "leave_zero";
  },
): Promise<boolean> {
  const [movement] = await transaction
    .select()
    .from(activities)
    .where(and(eq(activities.tenantId, tenantId), eq(activities.idempotencyKey, key)))
    .limit(1);
  if (movement === undefined || movement.positionId === null) return true;
  if (movement.note === BALANCE_UPDATED) {
    const balances = await listBalances(transaction, tenantId, movement.positionId);
    const change =
      movement.type === "deposit" ? new Decimal(movement.amount).negated() : new Decimal(movement.amount);
    const changed = takeUntilTyped(balances.filter(({ asOfDate }) => asOfDate >= movement.activityDate)).map(
      ({ id, amount }) => ({ id, amount: amount.plus(change) }),
    );
    if (options.whenSpent === "refuse" && changed.some(({ amount }) => amount.isNegative())) return false;
    for (const { id, amount } of changed) {
      await setAmount(transaction, tenantId, id, Decimal.max(amount, 0));
    }
  }
  await reverseActivities(transaction, tenantId, [movement], options);
  return true;
}
