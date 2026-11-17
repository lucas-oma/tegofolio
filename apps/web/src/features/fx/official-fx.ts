// SPDX-License-Identifier: AGPL-3.0-only
import { type Database } from "@tego/db";
import { listOfficialFxSources } from "@tego/jurisdictions-loader/catalog";
import { createFrankfurterFxProvider } from "@tego/providers";

import { type ServerEnv } from "../../env";
import { NO_WORK_BATCH } from "../../server/cron/cron-jobs";
import { type CronJob } from "../../server/cron/run-cron-job";
import { createFxBatch } from "./fx-job";
import { createFxRateRepository } from "./fx-rate-repository";

/** The `fx` batch for this deployment: the enabled packs' official sources, or no work when FX is off. */
export function createOfficialFxBatch(
  db: Database,
  env: Pick<ServerEnv, "FX_PROVIDER" | "FRANKFURTER_URL" | "ENABLED_JURISDICTIONS">,
): CronJob["processBatch"] {
  if (env.FX_PROVIDER === "off") return NO_WORK_BATCH;
  const sources = listOfficialFxSources(env.ENABLED_JURISDICTIONS);
  return createFxBatch({
    sources,
    fxRates: createFxRateRepository(db),
    providerFor: (source) =>
      createFrankfurterFxProvider({
        id: source.providerId,
        upstream: source.upstream,
        baseUrl: env.FRANKFURTER_URL,
        fetch: (input, init) => fetch(input, init),
      }),
  });
}
