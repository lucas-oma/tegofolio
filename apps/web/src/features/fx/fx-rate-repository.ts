// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode, type IsoDate, type TenantId } from "@tego/core";
import { fxRates, type Database } from "@tego/db";
import { type FxQuote } from "@tego/providers";
import { and, desc, eq, isNull, lte, or, sql } from "drizzle-orm";

/** A stored rate: 1 `base` = `rate` `quote` on `rateDate`, with where it came from. */
export type StoredFxRate = {
  readonly id: string;
  readonly origin: "provider" | "manual";
  readonly source: string;
  readonly base: string;
  readonly quote: string;
  readonly rateDate: string;
  readonly rate: string;
};

/** Exchange-rate data access: shared provider rates plus the household's manual ones. */
export function createFxRateRepository(db: Database) {
  return {
    /**
     * Saves official rates shared by every household (no tenant), one per source, pair and reported date.
     * Re-saving the same rate changes nothing; a corrected publication updates the stored rate.
     * Returns how many rows were inserted or changed.
     */
    async saveProviderRates(rates: readonly FxQuote[]): Promise<number> {
      let changed = 0;
      for (const rate of rates) {
        const rows = await db
          .insert(fxRates)
          .values({
            origin: "provider",
            tenantId: null,
            source: rate.source,
            base: rate.base,
            quote: rate.quote,
            rateDate: rate.date,
            rate: rate.value.toFixed(),
          })
          .onConflictDoUpdate({
            target: [fxRates.tenantId, fxRates.source, fxRates.base, fxRates.quote, fxRates.rateDate],
            set: { rate: sql`excluded.rate`, updatedAt: sql`now()` },
            setWhere: sql`${fxRates.rate} <> excluded.rate`,
          })
          .returning({ id: fxRates.id });
        changed += rows.length;
      }
      return changed;
    },

    /** Sets the household's manual rate for a date (replacing an earlier manual rate on that date). */
    async setManualRate(
      tenantId: TenantId,
      input: {
        readonly base: CurrencyCode;
        readonly quote: CurrencyCode;
        readonly rateDate: IsoDate;
        readonly rate: string;
      },
    ): Promise<void> {
      await db
        .insert(fxRates)
        .values({ origin: "manual", tenantId, source: "manual", ...input })
        .onConflictDoUpdate({
          target: [fxRates.tenantId, fxRates.source, fxRates.base, fxRates.quote, fxRates.rateDate],
          set: { rate: sql`excluded.rate`, updatedAt: sql`now()` },
        });
    },

    /**
     * The most recent rate for a pair (either direction) visible to the household. Latest date wins; on
     * the same date the household's manual rate wins over a provider's. `onOrBefore` ignores later rates.
     */
    async findLatestRate(
      tenantId: TenantId,
      a: CurrencyCode,
      b: CurrencyCode,
      options: { readonly onOrBefore?: IsoDate } = {},
    ): Promise<StoredFxRate | undefined> {
      const [row] = await db
        .select()
        .from(fxRates)
        .where(
          and(
            or(isNull(fxRates.tenantId), eq(fxRates.tenantId, tenantId)),
            or(
              and(eq(fxRates.base, a), eq(fxRates.quote, b)),
              and(eq(fxRates.base, b), eq(fxRates.quote, a)),
            ),
            options.onOrBefore === undefined ? undefined : lte(fxRates.rateDate, options.onOrBefore),
          ),
        )
        .orderBy(desc(fxRates.rateDate), sql`case when ${fxRates.origin} = 'manual' then 0 else 1 end`)
        .limit(1);
      return row === undefined
        ? undefined
        : {
            id: row.id,
            origin: row.origin === "manual" ? "manual" : "provider",
            source: row.source,
            base: row.base,
            quote: row.quote,
            rateDate: row.rateDate,
            rate: row.rate,
          };
    },
  };
}

export type FxRateRepository = ReturnType<typeof createFxRateRepository>;
