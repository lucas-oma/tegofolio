// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  isCashflowKind,
  isCashflowStatus,
  parseCurrencyCode,
  parseIsoDate,
  type CashflowKind,
  type CashflowStatus,
  type IsoDate,
  type Money,
  type TenantId,
} from "@tego/core";
import { expectedCashflows, instruments, positions, type Database } from "@tego/db";
import { and, asc, eq, isNull, ne } from "drizzle-orm";

/** An expected payment with the deposit it belongs to, for the income calendar and maturity ladder. */
export type CalendarPayment = {
  readonly id: string;
  readonly positionId: string;
  readonly accountId: string;
  readonly depositName: string;
  readonly kind: CashflowKind;
  readonly dueDate: IsoDate;
  /** When it's earned, before moving it to a business day. */
  readonly unadjustedDate: IsoDate;
  readonly amount: Money;
  readonly status: CashflowStatus;
};

/** Calendar data access, scoped to one household. */
export function createCalendarRepository(db: Database) {
  return {
    /** Every expected payment that isn't cancelled, by due date. */
    async listPayments(tenantId: TenantId): Promise<CalendarPayment[]> {
      const rows = await db
        .select({
          id: expectedCashflows.id,
          positionId: expectedCashflows.positionId,
          accountId: positions.accountId,
          depositName: instruments.name,
          kind: expectedCashflows.kind,
          dueDate: expectedCashflows.dueDate,
          unadjustedDate: expectedCashflows.unadjustedDate,
          amount: expectedCashflows.amount,
          currency: expectedCashflows.currency,
          status: expectedCashflows.status,
        })
        .from(expectedCashflows)
        .innerJoin(positions, eq(expectedCashflows.positionId, positions.id))
        .innerJoin(instruments, eq(positions.instrumentId, instruments.id))
        .where(
          and(
            eq(expectedCashflows.tenantId, tenantId),
            ne(expectedCashflows.status, "cancelled"),
            isNull(positions.deletedAt),
          ),
        )
        .orderBy(asc(expectedCashflows.dueDate), asc(instruments.name));
      return rows.flatMap((row) => {
        const dueDate = parseIsoDate(row.dueDate);
        const unadjustedDate = parseIsoDate(row.unadjustedDate);
        const currency = parseCurrencyCode(row.currency);
        if (
          !dueDate.ok ||
          !unadjustedDate.ok ||
          !currency.ok ||
          !isCashflowKind(row.kind) ||
          !isCashflowStatus(row.status)
        )
          return [];
        return [
          {
            id: row.id,
            positionId: row.positionId,
            accountId: row.accountId,
            depositName: row.depositName,
            kind: row.kind,
            dueDate: dueDate.value,
            unadjustedDate: unadjustedDate.value,
            amount: createMoney(row.amount, currency.value),
            status: row.status,
          },
        ];
      });
    },
  };
}

export type CalendarRepository = ReturnType<typeof createCalendarRepository>;
