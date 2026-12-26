// SPDX-License-Identifier: AGPL-3.0-only
import { UNIT_INSTRUMENT_TYPES } from "@tego/core";
import { type MarketDataProvider } from "@tego/providers";

import { type CronJob } from "../../server/cron/run-cron-job";
import { type SourcePriceRepository } from "./source-price-repository";

/** Requests a day left for people searching: a fifth, up to five. */
const calculateReserve = (dailyRequests: number): number => Math.min(5, Math.floor(dailyRequests / 5));

/** One refusal can be about a symbol; two in a row mean the limit was reached. */
const REFUSALS_TO_STOP = 2;

/** Enough to fill missed days. Older ones were saved when the symbol was chosen, if the source has them. */
const DAYS_TO_SAVE = 100;

/**
 * The daily `prices` batch (ADR-0038): one request per followed symbol, for all households together, those
 * waiting longest first, until the day's requests run out. A symbol counts as asked for even if the request
 * fails, so one without prices can't hold back the rest, and running it again the same day never goes over
 * the limit. A failure keeps the last price.
 */
export function createPriceBatch(options: {
  readonly provider: MarketDataProvider;
  readonly sourcePrices: SourcePriceRepository;
  readonly dailyRequests: number;
  /** Pauses between requests, so the source isn't asked in bursts. */
  readonly pause: () => Promise<void>;
}): CronJob["processBatch"] {
  const { provider, sourcePrices, dailyRequests, pause } = options;
  const sources = [...new Set(UNIT_INSTRUMENT_TYPES.map((type) => provider.getSource(type)))];
  return async ({ asOf, batchSize }) => {
    const used = await sourcePrices.countCheckedSymbols(sources, asOf);
    const available = dailyRequests - calculateReserve(dailyRequests) - used;
    let processedCount = 0;
    let failedCount = 0;
    if (available <= 0) return { processedCount, failedCount, isDone: true };
    const due = await sourcePrices.listDueSymbols(sources, { asOf, limit: Math.min(available, batchSize) });
    let refusals = 0;
    for (const [index, followed] of due.entries()) {
      if (index > 0) await pause();
      await sourcePrices.markChecked(followed, asOf);
      const fetched = await provider.fetchDailyPrices({ ...followed, before: asOf });
      if (fetched.ok) {
        await sourcePrices.savePrices(fetched.value.slice(0, DAYS_TO_SAVE));
        processedCount += 1;
        refusals = 0;
        continue;
      }
      failedCount += 1;
      refusals = fetched.error.code === "rate_limited" ? refusals + 1 : 0;
      if (refusals >= REFUSALS_TO_STOP) break;
    }
    return { processedCount, failedCount, isDone: true };
  };
}
