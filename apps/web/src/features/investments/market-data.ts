// SPDX-License-Identifier: AGPL-3.0-only
import { setTimeout as wait } from "node:timers/promises";

import { type Database } from "@tego/db";
import { createAlphaVantageProvider, type MarketDataProvider } from "@tego/providers";

import { type ServerEnv } from "../../env";
import { NO_WORK_BATCH } from "../../server/cron/cron-jobs";
import { type CronJob } from "../../server/cron/run-cron-job";
import { createPriceBatch } from "./price-job";
import { createSourcePriceRepository } from "./source-price-repository";

const PAUSE_MS = 1_500;

type PriceEnv = Pick<ServerEnv, "PRICE_PROVIDER" | "ALPHA_VANTAGE_API_KEY">;

/** The source of automatic prices this deployment uses; `undefined` when they're off. */
export function createMarketDataProvider(env: PriceEnv): MarketDataProvider | undefined {
  if (env.PRICE_PROVIDER === "off" || env.ALPHA_VANTAGE_API_KEY === undefined) return undefined;
  return createAlphaVantageProvider({
    apiKey: env.ALPHA_VANTAGE_API_KEY,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
  });
}

/** The `prices` batch for this deployment, or no work when automatic prices are off. */
export function createDailyPriceBatch(
  db: Database,
  env: PriceEnv & Pick<ServerEnv, "PRICE_DAILY_REQUESTS">,
): CronJob["processBatch"] {
  const provider = createMarketDataProvider(env);
  if (provider === undefined) return NO_WORK_BATCH;
  return createPriceBatch({
    provider,
    sourcePrices: createSourcePriceRepository(db),
    dailyRequests: env.PRICE_DAILY_REQUESTS,
    pause: () => wait(PAUSE_MS),
  });
}
