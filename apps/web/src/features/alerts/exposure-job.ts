// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "@tego/core";
import { type Database } from "@tego/db";

import { type CronJob } from "../../server/cron/run-cron-job";
import { type TenantContext } from "../../server/tenant-context";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createAlertJobRepository, createAlertRepository } from "./alert-repository";
import { refreshAlerts } from "./alert-service";

/**
 * The daily exposure batch (ADR-0027 §4): refreshes the alerts of each household not checked for `asOf` yet,
 * each with its own `tenantId`. An unexpected error stops the batch and the next run retries.
 */
export function createExposureBatch(db: Database, baseCurrency: CurrencyCode): CronJob["processBatch"] {
  const jobs = createAlertJobRepository(db);
  const alerts = createAlertRepository(db);
  return async ({ asOf, batchSize }) => {
    const due = await jobs.listHouseholdsDue(asOf, batchSize);
    let failedCount = 0;
    for (const tenantId of due) {
      const context: TenantContext = { userId: "system", userName: "system", tenantId, role: "member" };
      const refreshed = await refreshAlerts(context, {
        ...createCoverageDependencies(db, asOf),
        alerts,
        baseCurrency,
      });
      if (!refreshed.ok) failedCount += 1;
      await jobs.markEvaluated(tenantId, asOf);
    }
    return { processedCount: due.length - failedCount, failedCount, isDone: due.length < batchSize };
  };
}
