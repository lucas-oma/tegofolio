// SPDX-License-Identifier: AGPL-3.0-only
import { type CronJob } from "./run-cron-job";

/** Scheduled jobs and what each will do. The work itself arrives with the features (noted per job). */
export const CRON_JOB_NAMES = ["fx", "accruals", "reconcile", "exposure"] as const;

/** A scheduled job name, used in `/api/cron/<name>`. */
export type CronJobName = (typeof CRON_JOB_NAMES)[number];

/** Type guard for route parameters. */
export function isCronJobName(value: string): value is CronJobName {
  return CRON_JOB_NAMES.some((name) => name === value);
}

const nothingToDo = () => Promise.resolve({ processedCount: 0, failedCount: 0, isDone: true });

/** Job definitions. Each is idempotent per `asOf`; until its feature exists, it completes with no work. */
export const CRON_JOBS: Readonly<Record<CronJobName, CronJob>> = {
  // Phase 1: fetch each enabled pack's official FX rates into fx_rates (upsert by source, pair, date).
  fx: { name: "fx", batchSize: 50, maxBatches: 10, processBatch: nothingToDo },
  // Phase 1: snapshot accrued interest and valuations per position for asOf.
  accruals: { name: "accruals", batchSize: 200, maxBatches: 20, processBatch: nothingToDo },
  // Phase 1: mark expected cashflows late or missed and raise alerts.
  reconcile: { name: "reconcile", batchSize: 200, maxBatches: 20, processBatch: nothingToDo },
  // Phase 2: recompute coverage exposure per institution and evaluate X-ray rules.
  exposure: { name: "exposure", batchSize: 100, maxBatches: 20, processBatch: nothingToDo },
};
