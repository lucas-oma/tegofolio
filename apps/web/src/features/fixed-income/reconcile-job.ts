// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId } from "@tego/core";
import { findBusinessDayCalendar, type Database } from "@tego/db";

import { type CronJob } from "../../server/cron/run-cron-job";
import { createCashflowJobRepository, createCashflowRepository } from "./cashflow-repository";
import { syncPositionCashflows } from "./cashflow-service";

/**
 * The daily reconcile batch (ADR-0020): positions valued from their terms that weren't reconciled for
 * `asOf` yet, each synced with its own `tenantId`. Positions with invalid terms count as failed but are
 * marked done, so the run moves on; an unexpected error stops the batch and the next run retries.
 */
export function createReconcileBatch(db: Database): CronJob["processBatch"] {
  const jobs = createCashflowJobRepository(db);
  const cashflows = createCashflowRepository(db);
  const loadCalendar = (reference: Parameters<typeof findBusinessDayCalendar>[1]) =>
    findBusinessDayCalendar(db, reference);

  return async ({ asOf, batchSize }) => {
    const due = await jobs.listPositionsDueForReconciliation(asOf, batchSize);
    let failedCount = 0;
    for (const { tenantId, positionId } of due) {
      const tenant = parseEntityId("tenant", tenantId);
      if (!tenant.ok) throw new Error(`Stored tenant id ${tenantId} is invalid`);
      const result = await syncPositionCashflows(
        { tenantId: tenant.value, positionId, asOf },
        { cashflows, loadCalendar },
      );
      if (!result.ok) failedCount += 1;
    }
    return { processedCount: due.length - failedCount, failedCount, isDone: due.length < batchSize };
  };
}
