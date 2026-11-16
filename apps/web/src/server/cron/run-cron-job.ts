// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "@tego/core";

import { type Logger } from "../logger";

/** Outcome of one bounded batch. */
export type CronBatchResult = {
  readonly processedCount: number;
  readonly failedCount: number;
  /** True when no work is left for this `asOf`. */
  readonly isDone: boolean;
};

/**
 * A scheduled job (ADR-0013). `processBatch` must be idempotent: running it again for the same `asOf`
 * must not duplicate effects (upserts keyed by job, date and entity).
 */
export type CronJob = {
  readonly name: string;
  readonly batchSize: number;
  /** Upper bound per run, so a run fits serverless time limits; the next run continues. */
  readonly maxBatches: number;
  processBatch(input: { readonly asOf: IsoDate; readonly batchSize: number }): Promise<CronBatchResult>;
};

/** What a run did; logged and returned to the scheduler. */
export type CronRunSummary = {
  readonly job: string;
  readonly asOf: IsoDate;
  readonly batchCount: number;
  readonly processedCount: number;
  readonly failedCount: number;
  /** All work for `asOf` is done (false if the batch limit was hit or a batch threw). */
  readonly isComplete: boolean;
  readonly hasError: boolean;
  readonly durationMs: number;
};

/** Runs a job in bounded batches, logging start, end, counts, failures and duration (CONTRIBUTING §8). */
export async function runCronJob(options: {
  readonly job: CronJob;
  readonly asOf: IsoDate;
  readonly logger: Logger;
  readonly measureMs?: () => number;
}): Promise<CronRunSummary> {
  const { job, asOf, logger } = options;
  const measureMs = options.measureMs ?? (() => performance.now());
  const startedMs = measureMs();
  let batchCount = 0;
  let processedCount = 0;
  let failedCount = 0;
  let isComplete = false;
  let hasError = false;

  logger.info({ job: job.name, asOf }, "cron job started");
  while (batchCount < job.maxBatches) {
    try {
      const batch = await job.processBatch({ asOf, batchSize: job.batchSize });
      batchCount += 1;
      processedCount += batch.processedCount;
      failedCount += batch.failedCount;
      if (batch.isDone) {
        isComplete = true;
        break;
      }
    } catch (error: unknown) {
      hasError = true;
      logger.error(
        {
          job: job.name,
          asOf,
          batchNumber: batchCount + 1,
          errorName: error instanceof Error ? error.name : "unknown",
        },
        "cron batch failed",
      );
      break;
    }
  }

  const summary: CronRunSummary = {
    job: job.name,
    asOf,
    batchCount,
    processedCount,
    failedCount,
    isComplete,
    hasError,
    durationMs: Math.round(measureMs() - startedMs),
  };
  logger.info(summary, "cron job finished");
  return summary;
}
