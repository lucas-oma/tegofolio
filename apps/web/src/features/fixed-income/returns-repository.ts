// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, type IsoDate, type TenantId } from "@tego/core";
import { activities, expectedCashflows, instruments, positions, type Database } from "@tego/db";
import { and, eq, inArray, isNull, lte, ne, sql } from "drizzle-orm";

import { isOpenOn } from "../../server/is-open-on";
import { isNotTransferred } from "./is-not-transferred";

/** A deposit valued from its terms, with what its returns need. Raw values; the service parses them. */
export type DepositForReturns = {
  readonly positionId: string;
  readonly accountId: string;
  readonly currency: string;
  readonly terms: unknown;
  readonly expected: readonly {
    readonly id: string;
    readonly unadjustedDate: string;
    readonly amount: string;
    readonly kind: string;
  }[];
  readonly receipts: readonly {
    readonly cashflowId: string;
    readonly date: string;
    readonly cash: Decimal;
    readonly tax: Decimal;
  }[];
};

/** Data for returns (ADR-0023), scoped to one household; three queries regardless of the number of deposits. */
export function createReturnsRepository(db: Database) {
  return {
    async listDepositsForReturns(
      tenantId: TenantId,
      filter: {
        readonly accountId?: string;
        readonly positionId?: string;
        /** A chain of renewals: the deposits' returns are combined. */
        readonly positionIds?: readonly string[];
        /** Only deposits still open (renewed ones are closed): today, or at the end of a past day. */
        readonly openOn?: "today" | IsoDate;
      } = {},
    ): Promise<DepositForReturns[]> {
      const pastDate = filter.openOn === "today" ? undefined : filter.openOn;
      const held = await db
        .select({
          positionId: positions.id,
          accountId: positions.accountId,
          currency: instruments.currency,
          terms: instruments.terms,
        })
        .from(positions)
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(
            eq(positions.tenantId, tenantId),
            isNull(positions.deletedAt),
            eq(instruments.valuationMode, "accrual"),
            // Before it moved, the original was the one held.
            pastDate === undefined ? isNotTransferred() : lte(positions.openedOn, pastDate),
            filter.openOn === undefined ? undefined : isOpenOn(pastDate),
            filter.accountId === undefined ? undefined : eq(positions.accountId, filter.accountId),
            filter.positionId === undefined ? undefined : eq(positions.id, filter.positionId),
            filter.positionIds === undefined ? undefined : inArray(positions.id, [...filter.positionIds]),
          ),
        );
      if (held.length === 0) return [];
      const positionIds = held.map(({ positionId }) => positionId);

      const expected = await db
        .select({
          positionId: expectedCashflows.positionId,
          id: expectedCashflows.id,
          unadjustedDate: expectedCashflows.unadjustedDate,
          amount: expectedCashflows.amount,
          kind: expectedCashflows.kind,
        })
        .from(expectedCashflows)
        .where(
          and(
            eq(expectedCashflows.tenantId, tenantId),
            inArray(expectedCashflows.positionId, positionIds),
            ne(expectedCashflows.status, "cancelled"),
          ),
        );

      // Net receipts per payment and day: reversal entries and the entries they reverse are excluded.
      const receipts = await db
        .select({
          positionId: expectedCashflows.positionId,
          cashflowId: activities.expectedCashflowId,
          date: activities.activityDate,
          cash: sql<string>`coalesce(sum(${activities.amount}) filter (where ${activities.type} in ('interest', 'redemption')), 0)`,
          tax: sql<string>`coalesce(sum(${activities.amount}) filter (where ${activities.type} = 'tax_withholding'), 0)`,
        })
        .from(activities)
        .innerJoin(expectedCashflows, eq(activities.expectedCashflowId, expectedCashflows.id))
        .where(
          and(
            eq(activities.tenantId, tenantId),
            inArray(expectedCashflows.positionId, positionIds),
            isNull(activities.reversesActivityId),
            inArray(activities.type, ["interest", "redemption", "tax_withholding"]),
            sql`not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = ${activities.id})`,
          ),
        )
        .groupBy(expectedCashflows.positionId, activities.expectedCashflowId, activities.activityDate);

      return held.map((deposit) => ({
        ...deposit,
        expected: expected.filter((row) => row.positionId === deposit.positionId),
        receipts: receipts.flatMap((row) =>
          row.positionId === deposit.positionId && row.cashflowId !== null
            ? [
                {
                  cashflowId: row.cashflowId,
                  date: row.date,
                  cash: new Decimal(row.cash),
                  tax: new Decimal(row.tax),
                },
              ]
            : [],
        ),
      }));
    },
  };
}

export type ReturnsRepository = ReturnType<typeof createReturnsRepository>;
