// SPDX-License-Identifier: AGPL-3.0-only
import { addDays, parseCurrencyCode, parseIsoDate, type IsoDate } from "@tego/core";
import { type FxProvider } from "@tego/providers";

import { type CronJob } from "../../server/cron/run-cron-job";
import { type FxRateRepository } from "./fx-rate-repository";

/** One official rate source of an enabled pack (from the compiled catalog). */
export type OfficialFxSource = {
  readonly quoteCurrency: string;
  readonly providerId: string;
  /** The upstream publisher inside the provider (e.g. a central bank's code). */
  readonly upstream: string;
  readonly baseCurrencies: readonly string[];
};

/** Days without publications in a row (weekends, holidays) are fewer than this. */
const LONGEST_PAUSE_DAYS = 10;

type DateRange = { readonly from: IsoDate; readonly to: IsoDate };

/** What to ask for: the days since the last one stored, and those before the first if they're needed. */
function listMissingRanges(input: {
  readonly stored: DateRange | undefined;
  readonly firstDayHeld: IsoDate | undefined;
  readonly asOf: IsoDate;
}): readonly DateRange[] {
  const { stored, firstDayHeld, asOf } = input;
  // Whole years, so the source never sees the day someone opened a product.
  const yearStart = parseIsoDate(`${(firstDayHeld ?? asOf).slice(0, 4)}-01-01`);
  const neededFrom = yearStart.ok && yearStart.value < asOf ? yearStart.value : asOf;
  if (stored === undefined) return [{ from: addDays(neededFrom, -LONGEST_PAUSE_DAYS), to: asOf }];
  const recent = { from: stored.to < asOf ? stored.to : addDays(asOf, -LONGEST_PAUSE_DAYS), to: asOf };
  return stored.from <= addDays(neededFrom, LONGEST_PAUSE_DAYS)
    ? [recent]
    : [{ from: addDays(neededFrom, -LONGEST_PAUSE_DAYS), to: stored.from }, recent];
}

/**
 * The daily `fx` batch (ADR-0022): for each enabled pack's official source, fetch each base currency's rates
 * into the pack currency and save them with the dates the source reports. It continues from the last day
 * stored, so days it didn't run fill in, and goes back once as far as someone held that currency
 * (ADR-0037 §4). Idempotent: each day's rate is saved once. A failed fetch counts as failed and keeps the last stored rate, which the UI
 * then flags as stale.
 */
export function createFxBatch(options: {
  readonly sources: readonly OfficialFxSource[];
  readonly providerFor: (source: OfficialFxSource) => FxProvider;
  readonly fxRates: FxRateRepository;
}): CronJob["processBatch"] {
  return async ({ asOf }) => {
    let processedCount = 0;
    let failedCount = 0;
    for (const source of options.sources) {
      const quote = parseCurrencyCode(source.quoteCurrency);
      if (!quote.ok) throw new Error(`Pack currency ${source.quoteCurrency} is invalid`);
      const provider = options.providerFor(source);
      for (const baseCode of source.baseCurrencies) {
        const base = parseCurrencyCode(baseCode);
        if (!base.ok) throw new Error(`Base currency ${baseCode} is invalid`);
        const pair = { base: base.value, quote: quote.value };
        const ranges = listMissingRanges({
          stored: await options.fxRates.findStoredRange({ source: source.providerId, ...pair }),
          firstDayHeld: await options.fxRates.findFirstDayHeld(base.value),
          asOf,
        });
        let hasFailed = false;
        for (const range of ranges) {
          const fetched = await provider.fetchRates({ base: base.value, quotes: [quote.value], ...range });
          if (fetched.ok) await options.fxRates.saveProviderRates(fetched.value);
          else hasFailed = true;
        }
        if (hasFailed) failedCount += 1;
        else processedCount += 1;
      }
    }
    return { processedCount, failedCount, isDone: true };
  };
}
