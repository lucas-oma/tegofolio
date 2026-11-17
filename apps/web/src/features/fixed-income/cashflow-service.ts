// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";

import {
  classifyCashflowStatus,
  createMoney,
  diffExpectedCashflows,
  err,
  generateCashflowSchedule,
  NO_HOLIDAYS_CALENDAR,
  ok,
  planExpectedCashflows,
  type CashflowStatus,
  type IsoDate,
  type Result,
  type TenantId,
} from "@tego/core";
import { parseFixedRateTerms, type CalendarReference, type LoadedBusinessDayCalendar } from "@tego/db";

import { type AppError } from "../../server/domain-error-mapping";
import { type CashflowRepository } from "./cashflow-repository";

/** What a sync changed. */
export type CashflowSyncSummary = {
  readonly insertedCount: number;
  readonly updatedCount: number;
  readonly cancelledCount: number;
  readonly statusChangeCount: number;
};

/** Loads a business-day calendar (shared reference data). */
export type CalendarLoader = (reference: CalendarReference) => Promise<LoadedBusinessDayCalendar | undefined>;

/**
 * Brings a position's expected cashflows in line with its terms and calendar, then reconciles each one
 * against the activities linked to it, as of `asOf` (ADR-0020). Idempotent: unchanged terms, calendar and
 * activities change nothing. Paid and partial cashflows are history and keep their amounts.
 *
 * The position is marked reconciled for `asOf` even when its terms or calendar are invalid, so the daily
 * job moves on; the error is returned for logging and display.
 */
export async function syncPositionCashflows(
  input: { readonly tenantId: TenantId; readonly positionId: string; readonly asOf: IsoDate },
  dependencies: { readonly cashflows: CashflowRepository; readonly loadCalendar: CalendarLoader },
): Promise<Result<CashflowSyncSummary, AppError>> {
  const { tenantId, positionId, asOf } = input;
  const { cashflows } = dependencies;
  const position = await cashflows.findAccrualPosition(tenantId, positionId);
  if (position === undefined) return err({ code: "position_not_found" });

  const parsed = parseFixedRateTerms(position.terms, position.currency);
  if (!parsed.ok) {
    await cashflows.saveReconciliation(tenantId, positionId, [], asOf);
    return err({ code: "invalid_stored_terms", details: parsed.error.details });
  }
  const loaded =
    parsed.value.calendar === null ? null : await dependencies.loadCalendar(parsed.value.calendar);
  if (loaded === undefined) {
    await cashflows.saveReconciliation(tenantId, positionId, [], asOf);
    return err({ code: "calendar_not_found" });
  }

  const schedule = generateCashflowSchedule({
    terms: parsed.value.terms,
    calendar: loaded?.calendar ?? NO_HOLIDAYS_CALENDAR,
  });
  if (!schedule.ok) {
    await cashflows.saveReconciliation(tenantId, positionId, [], asOf);
    return err({ code: "invalid_stored_terms", details: { issues: [schedule.error.details.reason] } });
  }

  const termsHash = createHash("sha256")
    .update(
      JSON.stringify({
        terms: position.terms,
        currency: position.currency,
        calendar: loaded?.fingerprint ?? null,
      }),
    )
    .digest("hex");
  const diff = diffExpectedCashflows({
    existing: await cashflows.listExpectedCashflows(tenantId, positionId),
    planned: planExpectedCashflows(schedule.value),
    termsHash,
  });
  await cashflows.applyCashflowDiff(tenantId, positionId, diff, termsHash);

  const received = await cashflows.sumReceivedByCashflow(tenantId, positionId);
  const changes: { id: string; status: CashflowStatus }[] = [];
  for (const row of await cashflows.listExpectedCashflows(tenantId, positionId)) {
    if (row.status === "cancelled") continue;
    const status = classifyCashflowStatus({
      expected: row.amount,
      received: createMoney(received.get(row.id)?.toFixed() ?? "0", row.amount.currency),
      dueDate: row.dueDate,
      asOf,
    });
    if (status !== row.status) changes.push({ id: row.id, status });
  }
  await cashflows.saveReconciliation(tenantId, positionId, changes, asOf);

  return ok({
    insertedCount: diff.toInsert.length,
    updatedCount: diff.toUpdate.length,
    cancelledCount: diff.toCancel.length,
    statusChangeCount: changes.length,
  });
}
