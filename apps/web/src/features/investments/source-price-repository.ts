// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, type CurrencyCode, type InstrumentType, type IsoDate } from "@tego/core";
import { instruments, positions, prices, type Database } from "@tego/db";
import { type PriceQuote } from "@tego/providers";
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";

const ROWS_PER_INSERT = 1_000;

/** Something at least one household follows the price of. */
export type FollowedSymbol = {
  readonly source: string;
  readonly symbol: string;
  readonly currency: CurrencyCode;
  readonly instrumentType: InstrumentType;
};

/**
 * Prices that come from a source, shared by every household like exchange rates. What the daily job reads
 * here is only which symbols are followed, never by whom.
 */
export function createSourcePriceRepository(db: Database) {
  const isHeld = and(isNull(positions.deletedAt), isNull(positions.closedOn), isNull(instruments.deletedAt));
  return {
    /** Symbols not asked for on `asOf` yet, those waiting longest first. */
    async listDueSymbols(
      sources: readonly string[],
      { asOf, limit }: { readonly asOf: IsoDate; readonly limit: number },
    ): Promise<readonly FollowedSymbol[]> {
      const lastCheckedOn = sql`max(${instruments.priceCheckedOn})`;
      const rows = await db
        .select({
          source: instruments.priceSource,
          symbol: instruments.symbol,
          currency: instruments.currency,
          instrumentType: sql<InstrumentType>`min(${instruments.instrumentType})`,
        })
        .from(instruments)
        .innerJoin(positions, eq(positions.instrumentId, instruments.id))
        .where(and(isHeld, inArray(instruments.priceSource, [...sources])))
        .groupBy(instruments.priceSource, instruments.symbol, instruments.currency)
        .having(sql`${lastCheckedOn} is null or ${lastCheckedOn} < ${asOf}`)
        .orderBy(sql`${lastCheckedOn} asc nulls first`, instruments.symbol, instruments.currency)
        .limit(limit);
      return rows.flatMap(({ source, symbol, currency, instrumentType }) => {
        const parsed = parseCurrencyCode(currency);
        if (source === null || symbol === null || !parsed.ok) return [];
        return [{ source, symbol, currency: parsed.value, instrumentType }];
      });
    },

    /** How many symbols were already asked for on `asOf`. */
    async countCheckedSymbols(sources: readonly string[], asOf: IsoDate): Promise<number> {
      const checked = db
        .selectDistinct({
          source: instruments.priceSource,
          symbol: instruments.symbol,
          currency: instruments.currency,
        })
        .from(instruments)
        .where(and(inArray(instruments.priceSource, [...sources]), eq(instruments.priceCheckedOn, asOf)))
        .as("checked");
      const [row] = await db.select({ total: count() }).from(checked);
      return row?.total ?? 0;
    },

    /** Notes that a symbol was asked for, for every household that follows it. */
    async markChecked({ source, symbol, currency }: FollowedSymbol, asOf: IsoDate): Promise<void> {
      await db
        .update(instruments)
        .set({ priceCheckedOn: asOf })
        .where(
          and(
            eq(instruments.priceSource, source),
            eq(instruments.symbol, symbol),
            eq(instruments.currency, currency),
          ),
        );
    },

    /** Saves prices once per day, correcting those the source changed. */
    async savePrices(quotes: readonly PriceQuote[]): Promise<void> {
      // In parts, because a coin can come with its whole history and a statement takes a limited number of values.
      for (let start = 0; start < quotes.length; start += ROWS_PER_INSERT) {
        await db
          .insert(prices)
          .values(
            quotes.slice(start, start + ROWS_PER_INSERT).map(({ source, symbol, date, price }) => ({
              origin: "provider",
              source,
              symbol,
              currency: price.currency,
              priceDate: date,
              price: price.amount.toFixed(),
            })),
          )
          .onConflictDoUpdate({
            target: [prices.source, prices.symbol, prices.currency, prices.priceDate],
            set: { price: sql`excluded.price`, updatedAt: sql`now()` },
            setWhere: sql`${prices.price} <> excluded.price`,
          });
      }
    },
  };
}

export type SourcePriceRepository = ReturnType<typeof createSourcePriceRepository>;
