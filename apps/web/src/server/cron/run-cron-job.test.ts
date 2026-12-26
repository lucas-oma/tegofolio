// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate } from "@tego/core";
import { describe, expect, it } from "vitest";

import { createLogger } from "../logger";
import { createCronJobs, isCronJobName, NO_WORK_BATCH } from "./cron-jobs";
import { isAuthorizedCronRequest } from "./is-authorized-cron-request";
import { runCronJob, type CronJob } from "./run-cron-job";

const parsed = parseIsoDate("2026-11-16");
if (!parsed.ok) throw new Error("bad date");
const asOf: IsoDate = parsed.value;

function captureLogger(): { logger: ReturnType<typeof createLogger>; lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: "info",
    service: "test",
    destination: { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
  });
  return { logger, lines };
}

function jobWithBatches(results: readonly ("more" | "done" | "throw")[]): CronJob {
  let call = 0;
  return {
    name: "test_job",
    batchSize: 10,
    maxBatches: 3,
    processBatch: () => {
      const result = results[call] ?? "done";
      call += 1;
      if (result === "throw") return Promise.reject(new Error("database unavailable"));
      return Promise.resolve({ processedCount: 10, failedCount: 1, isDone: result === "done" });
    },
  };
}

describe("runCronJob", () => {
  it("runs batches until done and logs a summary", async () => {
    const { logger, lines } = captureLogger();
    const summary = await runCronJob({
      job: jobWithBatches(["more", "done"]),
      asOf,
      logger,
      measureMs: () => 0,
    });
    expect(summary).toEqual({
      job: "test_job",
      asOf,
      batchCount: 2,
      processedCount: 20,
      failedCount: 2,
      isComplete: true,
      hasError: false,
      durationMs: 0,
    });
    expect(lines.map((line) => line["msg"])).toEqual(["cron job started", "cron job finished"]);
  });

  it("stops at maxBatches so a run fits time limits; the next run continues", async () => {
    const { logger } = captureLogger();
    const summary = await runCronJob({ job: jobWithBatches(["more", "more", "more", "more"]), asOf, logger });
    expect(summary.batchCount).toBe(3);
    expect(summary.isComplete).toBe(false);
  });

  it("stops on a failing batch and logs the error name only", async () => {
    const { logger, lines } = captureLogger();
    const summary = await runCronJob({ job: jobWithBatches(["more", "throw"]), asOf, logger });
    expect(summary).toMatchObject({ batchCount: 1, hasError: true, isComplete: false });
    const failure = lines.find((line) => line["msg"] === "cron batch failed");
    expect(failure).toMatchObject({ errorName: "Error", batchNumber: 2 });
    expect(JSON.stringify(lines)).not.toContain("database unavailable");
  });

  it("every defined job completes and is safe to re-run", async () => {
    const { logger } = captureLogger();
    for (const job of Object.values(
      createCronJobs({
        fx: NO_WORK_BATCH,
        prices: NO_WORK_BATCH,
        reconcile: NO_WORK_BATCH,
        exposure: NO_WORK_BATCH,
      }),
    )) {
      const first = await runCronJob({ job, asOf, logger, measureMs: () => 0 });
      const second = await runCronJob({ job, asOf, logger, measureMs: () => 0 });
      expect(second).toEqual(first);
      expect(first.isComplete).toBe(true);
    }
  });
});

describe("cron request guards", () => {
  const secret = "a".repeat(40);

  it("accepts only the exact bearer secret", () => {
    expect(isAuthorizedCronRequest(new Headers({ authorization: `Bearer ${secret}` }), secret)).toBe(true);
    expect(isAuthorizedCronRequest(new Headers({ authorization: `Bearer ${secret}x` }), secret)).toBe(false);
    expect(isAuthorizedCronRequest(new Headers({ authorization: secret }), secret)).toBe(false);
    expect(isAuthorizedCronRequest(new Headers(), secret)).toBe(false);
  });

  it("knows the job names", () => {
    expect(isCronJobName("fx")).toBe(true);
    expect(isCronJobName("drop_tables")).toBe(false);
  });
});
