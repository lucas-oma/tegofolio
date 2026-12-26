// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  Decimal,
  findPriceOn,
  InvariantViolationError,
  parseCurrencyCode,
  parseIsoDate,
  type CurrencyCode,
  type DatedPrice,
  type IsoDate,
  type OpeningUnits,
  type TenantId,
  type UnitEntry,
  type UnitIncome,
} from "@tego/core";
import { activities, holdingsSnapshots, instruments, positions, prices, type Database } from "@tego/db";
import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";

import { groupBy } from "../../server/group-by";
import { isNotReversed } from "../fixed-income/reverse-activities";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** An entry of the ledger, with the id needed to undo it. */
export type RecordedEntry = (UnitEntry | UnitIncome) & { readonly activityId: string };

/** Everything recorded for something held in units. */
export type UnitHistory = {
  readonly currency: CurrencyCode;
  /** The last time the units were entered by hand; entries count from that date. */
  readonly opening: (OpeningUnits & { readonly date: IsoDate }) | undefined;
  /** Whether the units were entered by hand more than once, so when they were bought isn't known. */
  readonly hasEarlierUnits: boolean;
  /** Oldest first, without those undone. */
  readonly entries: readonly RecordedEntry[];
  /** Newest first. */
  readonly prices: readonly DatedPrice[];
};

const toDate = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new InvariantViolationError("invalid_stored_date", `Invalid stored date: ${value}`);
  return parsed.value;
};

/** Changes in units, without dividends and fees. */
export const isUnitEntry = <E extends RecordedEntry>(entry: E): entry is E & UnitEntry =>
  entry.type === "buy" || entry.type === "sell" || entry.type === "split";

function toEntry(row: typeof activities.$inferSelect, currency: CurrencyCode): RecordedEntry[] {
  const base = { activityId: row.id, date: toDate(row.activityDate) };
  const amount = createMoney(row.amount, currency);
  const quantity = new Decimal(row.quantity ?? "0");
  switch (row.type) {
    case "buy":
    case "sell": {
      const fee = row.feeAmount === null ? undefined : createMoney(row.feeAmount, currency);
      return [{ ...base, type: row.type, quantity, amount, fee }];
    }
    case "split":
      return [{ ...base, type: "split", ratio: quantity }];
    case "dividend":
    case "fee":
      return [{ ...base, type: row.type, amount }];
    default:
      return [];
  }
}

/** Enough to have a price on the first day, even if the source was late. */
const PRICE_DAYS_BEFORE_HELD = 100;

type StoredPrice = { readonly priceDate: string; readonly price: string };

/** One price a day, newest first: the typed one if there's one. */
function mergePrices(
  typed: readonly StoredPrice[],
  fromSource: readonly StoredPrice[],
  currency: CurrencyCode,
): DatedPrice[] {
  const typedDates = new Set(typed.map(({ priceDate }) => priceDate));
  const toPrice = (isManual: boolean) => (row: StoredPrice) => ({
    date: toDate(row.priceDate),
    price: createMoney(row.price, currency),
    isManual,
  });
  return [
    ...typed.map(toPrice(true)),
    ...fromSource.filter(({ priceDate }) => !typedDates.has(priceDate)).map(toPrice(false)),
  ].sort((a, b) => b.date.localeCompare(a.date));
}

/** The history of the given positions (those held in units), in four queries however many there are. */
export async function loadUnitHistories(
  executor: Database | Transaction,
  tenantId: TenantId,
  positionIds: readonly string[],
  /** Leaves out units entered by hand after this day. Entries and prices keep their dates. */
  pastDate?: IsoDate,
): Promise<ReadonlyMap<string, UnitHistory>> {
  if (positionIds.length === 0) return new Map();
  const ids = [...positionIds];
  const held = await executor
    .select({
      positionId: positions.id,
      instrumentId: instruments.id,
      currency: instruments.currency,
      snapshot: holdingsSnapshots,
    })
    .from(positions)
    .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
    .leftJoin(
      holdingsSnapshots,
      and(
        eq(holdingsSnapshots.positionId, positions.id),
        pastDate === undefined ? undefined : lte(holdingsSnapshots.asOfDate, pastDate),
      ),
    )
    .where(
      and(
        eq(positions.tenantId, tenantId),
        inArray(positions.id, ids),
        eq(instruments.valuationMode, "market_price"),
      ),
    )
    .orderBy(desc(holdingsSnapshots.asOfDate));
  const entries = groupBy(
    await executor
      .select()
      .from(activities)
      .where(
        and(
          eq(activities.tenantId, tenantId),
          inArray(activities.positionId, ids),
          isNull(activities.reversesActivityId),
          isNotReversed(),
        ),
      )
      .orderBy(asc(activities.activityDate), asc(activities.createdAt), asc(activities.id)),
    ({ positionId }) => positionId,
  );
  const typedPrices = groupBy(
    await executor
      .select()
      .from(prices)
      .where(
        and(
          eq(prices.tenantId, tenantId),
          inArray(prices.instrumentId, [...new Set(held.map(({ instrumentId }) => instrumentId))]),
        ),
      )
      .orderBy(desc(prices.priceDate)),
    ({ instrumentId }) => instrumentId,
  );
  const sourcePrices = groupBy(
    await executor
      .select({ instrumentId: instruments.id, priceDate: prices.priceDate, price: prices.price })
      .from(instruments)
      .innerJoin(positions, eq(positions.instrumentId, instruments.id))
      .innerJoin(
        prices,
        and(
          eq(prices.origin, "provider"),
          eq(prices.source, instruments.priceSource),
          eq(prices.symbol, instruments.symbol),
          eq(prices.currency, instruments.currency),
        ),
      )
      .where(
        and(
          eq(instruments.tenantId, tenantId),
          inArray(positions.id, ids),
          // A coin can have many years of prices from before it was held.
          sql`${prices.priceDate} >= ${positions.openedOn} - ${PRICE_DAYS_BEFORE_HELD}::int`,
        ),
      ),
    ({ instrumentId }) => instrumentId,
  );

  const histories = new Map<string, UnitHistory>();
  for (const [positionId, rows] of groupBy(held, (row) => row.positionId)) {
    const [first] = rows;
    const currency = parseCurrencyCode(first?.currency ?? "");
    if (first === undefined || !currency.ok) continue;
    const { snapshot } = first;
    histories.set(positionId, {
      currency: currency.value,
      opening:
        snapshot === null
          ? undefined
          : {
              date: toDate(snapshot.asOfDate),
              quantity: new Decimal(snapshot.quantity ?? "0"),
              cost:
                snapshot.principalAmount === null
                  ? undefined
                  : createMoney(snapshot.principalAmount, currency.value),
            },
      hasEarlierUnits: rows.length > 1,
      entries: (entries.get(positionId) ?? []).flatMap((row) => toEntry(row, currency.value)),
      prices: mergePrices(
        typedPrices.get(first.instrumentId) ?? [],
        sourcePrices.get(first.instrumentId) ?? [],
        currency.value,
      ),
    });
  }
  return histories;
}

/** Far enough that nothing recorded is left out: entries and prices can't be dated in the future. */
export const END_OF_TIME = toDate("9999-12-31");

/** The latest price, if there's any. */
export const findLatestPrice = (history: UnitHistory): DatedPrice | undefined =>
  findPriceOn(history.prices, END_OF_TIME);
