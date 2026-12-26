// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  Decimal,
  isCashflowKind,
  isCashflowStatus,
  parseCurrencyCode,
  parseIsoDate,
  type CashflowDiff,
  type CashflowStatus,
  type CurrencyCode,
  type IsoDate,
  type StoredCashflow,
  type TenantId,
} from "@tego/core";
import { activities, expectedCashflows, instruments, positions, type Database } from "@tego/db";
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";

import { isNotTransferred } from "./is-not-transferred";
import { RECEIPT_ACTIVITY_TYPES } from "./receipt-activity-types";

/** A position whose value comes from its terms (`valuation_mode = accrual`). */
export type AccrualPosition = {
  readonly positionId: string;
  readonly currency: CurrencyCode;
  /** Raw `instruments.terms`, validated by the service. */
  readonly terms: unknown;
};

/** Expected cashflow data access, scoped to one household. */
export function createCashflowRepository(db: Database) {
  return {
    async findAccrualPosition(tenantId: TenantId, positionId: string): Promise<AccrualPosition | undefined> {
      const [row] = await db
        .select({ positionId: positions.id, currency: instruments.currency, terms: instruments.terms })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            eq(positions.id, positionId),
            isNull(positions.deletedAt),
            eq(instruments.valuationMode, "accrual"),
          ),
        )
        .limit(1);
      if (row === undefined) return undefined;
      const currency = parseCurrencyCode(row.currency);
      if (!currency.ok) throw new Error(`Stored currency ${row.currency} is invalid`);
      return { positionId: row.positionId, currency: currency.value, terms: row.terms };
    },

    async listExpectedCashflows(tenantId: TenantId, positionId: string): Promise<StoredCashflow<string>[]> {
      const rows = await db
        .select()
        .from(expectedCashflows)
        .where(and(eq(expectedCashflows.tenantId, tenantId), eq(expectedCashflows.positionId, positionId)))
        .orderBy(asc(expectedCashflows.dueDate), asc(expectedCashflows.kind));
      return rows.map((row) => {
        const unadjustedDate = parseIsoDate(row.unadjustedDate);
        const dueDate = parseIsoDate(row.dueDate);
        const currency = parseCurrencyCode(row.currency);
        if (
          !unadjustedDate.ok ||
          !dueDate.ok ||
          !currency.ok ||
          !isCashflowKind(row.kind) ||
          !isCashflowStatus(row.status)
        ) {
          throw new Error(`Expected cashflow ${row.id} has invalid stored values`);
        }
        return {
          id: row.id,
          kind: row.kind,
          unadjustedDate: unadjustedDate.value,
          dueDate: dueDate.value,
          amount: createMoney(row.amount, currency.value),
          status: row.status,
          termsHash: row.termsHash,
        };
      });
    },

    /** Applies a diff in one transaction. Updated and revived rows go back to `expected`. */
    async applyCashflowDiff(
      tenantId: TenantId,
      positionId: string,
      diff: CashflowDiff<string>,
      termsHash: string,
    ): Promise<void> {
      await db.transaction(async (transaction) => {
        if (diff.toInsert.length > 0) {
          await transaction.insert(expectedCashflows).values(
            diff.toInsert.map((row) => ({
              tenantId,
              positionId,
              kind: row.kind,
              unadjustedDate: row.unadjustedDate,
              dueDate: row.dueDate,
              amount: row.amount.amount.toFixed(),
              currency: row.amount.currency,
              termsHash,
            })),
          );
        }
        for (const row of diff.toUpdate) {
          await transaction
            .update(expectedCashflows)
            .set({
              dueDate: row.dueDate,
              amount: row.amount.amount.toFixed(),
              currency: row.amount.currency,
              status: "expected",
              termsHash,
            })
            .where(and(eq(expectedCashflows.tenantId, tenantId), eq(expectedCashflows.id, row.id)));
        }
        if (diff.toCancel.length > 0) {
          await transaction
            .update(expectedCashflows)
            .set({ status: "cancelled" })
            .where(
              and(
                eq(expectedCashflows.tenantId, tenantId),
                inArray(expectedCashflows.id, [...diff.toCancel]),
              ),
            );
        }
      });
    },

    /**
     * Amount received per expected cashflow: linked receipt activities, excluding reversal entries and the
     * entries they reverse.
     */
    async sumReceivedByCashflow(tenantId: TenantId, positionId: string): Promise<Map<string, Decimal>> {
      const rows = await db
        .select({
          expectedCashflowId: activities.expectedCashflowId,
          total: sql<string>`sum(${activities.amount})`,
        })
        .from(activities)
        // By payment, not by position: a transferred deposit takes its payments along (ADR-0028 §6).
        .innerJoin(expectedCashflows, eq(activities.expectedCashflowId, expectedCashflows.id))
        .where(
          and(
            eq(activities.tenantId, tenantId),
            eq(expectedCashflows.positionId, positionId),
            isNull(activities.reversesActivityId),
            inArray(activities.type, [...RECEIPT_ACTIVITY_TYPES]),
            sql`not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = ${activities.id})`,
          ),
        )
        .groupBy(activities.expectedCashflowId);
      const received = new Map<string, Decimal>();
      for (const row of rows) {
        if (row.expectedCashflowId !== null) received.set(row.expectedCashflowId, new Decimal(row.total));
      }
      return received;
    },

    /** Late or missed expected payments across the household, for the home notice. */
    async listOverdueCashflows(tenantId: TenantId): Promise<{ positionId: string; dueDate: string }[]> {
      return db
        .select({ positionId: expectedCashflows.positionId, dueDate: expectedCashflows.dueDate })
        .from(expectedCashflows)
        .innerJoin(positions, eq(expectedCashflows.positionId, positions.id))
        .where(
          and(
            eq(expectedCashflows.tenantId, tenantId),
            isNull(positions.deletedAt),
            inArray(expectedCashflows.status, ["late", "missed"]),
          ),
        );
    },

    /** Saves new statuses and marks the position reconciled for `asOf`. */
    async saveReconciliation(
      tenantId: TenantId,
      positionId: string,
      statuses: readonly { readonly id: string; readonly status: CashflowStatus }[],
      asOf: IsoDate,
    ): Promise<void> {
      await db.transaction(async (transaction) => {
        for (const { id, status } of statuses) {
          await transaction
            .update(expectedCashflows)
            .set({ status })
            .where(and(eq(expectedCashflows.tenantId, tenantId), eq(expectedCashflows.id, id)));
        }
        await transaction
          .update(positions)
          .set({ cashflowsReconciledOn: asOf })
          .where(and(eq(positions.tenantId, tenantId), eq(positions.id, positionId)));
      });
    },
  };
}

export type CashflowRepository = ReturnType<typeof createCashflowRepository>;

/**
 * Cross-household queries for the scheduled reconcile job only (ADR-0020). Services never use these for
 * a request; each returned position is then processed with its own `tenantId`.
 */
export function createCashflowJobRepository(db: Database) {
  return {
    async listPositionsDueForReconciliation(
      asOf: IsoDate,
      limit: number,
    ): Promise<{ readonly tenantId: string; readonly positionId: string }[]> {
      return db
        .select({ tenantId: positions.tenantId, positionId: positions.id })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(
            isNull(positions.deletedAt),
            eq(instruments.valuationMode, "accrual"),
            isNotTransferred(),
            or(isNull(positions.cashflowsReconciledOn), lt(positions.cashflowsReconciledOn, asOf)),
          ),
        )
        .orderBy(asc(positions.id))
        .limit(limit);
    },
  };
}
