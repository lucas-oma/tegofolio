// SPDX-License-Identifier: AGPL-3.0-only
import { type CronJob } from "./run-cron-job";

/** Scheduled jobs and what each will do. The work itself arrives with the features (noted per job). */
export const CRON_JOB_NAMES = ["fx", "prices", "accruals", "reconcile", "exposure"] as const;

/** A scheduled job name, used in `/api/cron/<name>`. */
export type CronJobName = (typeof CRON_JOB_NAMES)[number];

/** Type guard for route parameters. */
export function isCronJobName(value: string): value is CronJobName {
  return CRON_JOB_NAMES.some((name) => name === value);
}

const nothingToDo = () => Promise.resolve({ processedCount: 0, failedCount: 0, isDone: true });

/**
 * Job definitions. Each is idempotent per `asOf`; until its feature exists, it completes with no work.
 * Jobs that need the database receive their batch function, so this module stays free of I/O.
 */
export function createCronJobs(batches: {
  readonly fx: CronJob["processBatch"];
  readonly prices: CronJob["processBatch"];
  readonly reconcile: CronJob["processBatch"];
  readonly exposure: CronJob["processBatch"];
}): Readonly<Record<CronJobName, CronJob>> {
  return {
    // Each enabled pack's official FX rates into fx_rates, by source, pair and reported date (ADR-0022).
    fx: { name: "fx", batchSize: 50, maxBatches: 1, processBatch: batches.fx },
    // Finished days' prices of the products that follow a source, within its daily limit (ADR-0038).
    prices: { name: "prices", batchSize: 1000, maxBatches: 1, processBatch: batches.prices },
    // Phase 1: snapshot accrued interest and valuations per position for asOf.
    accruals: { name: "accruals", batchSize: 200, maxBatches: 20, processBatch: nothingToDo },
    // Sync expected cashflows with terms and calendars, then mark them paid, late or missed (ADR-0020).
    reconcile: { name: "reconcile", batchSize: 200, maxBatches: 20, processBatch: batches.reconcile },
    // Check each household's alert rules against its coverage and exposure (ADR-0027).
    exposure: { name: "exposure", batchSize: 100, maxBatches: 20, processBatch: batches.exposure },
  };
}

/** A batch function with no work, for jobs whose feature isn't built yet and for tests. */
export const NO_WORK_BATCH: CronJob["processBatch"] = nothingToDo;
