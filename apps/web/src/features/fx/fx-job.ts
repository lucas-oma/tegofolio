// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode } from "@tego/core";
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

/**
 * The daily `fx` batch (ADR-0022): for each enabled pack's official source, fetch each base currency's rate
 * into the pack currency for `asOf` and save it with the date the source reports. Idempotent: the same
 * day's rates are saved once. A failed fetch counts as failed and keeps the last stored rate, which the UI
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
        const fetched = await provider.fetchRates({ base: base.value, quotes: [quote.value], date: asOf });
        if (!fetched.ok) {
          failedCount += 1;
          continue;
        }
        await options.fxRates.saveProviderRates(fetched.value);
        processedCount += 1;
      }
    }
    return { processedCount, failedCount, isDone: true };
  };
}
