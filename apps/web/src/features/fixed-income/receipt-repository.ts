// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate, type TenantId } from "@tego/core";
import { activities, expectedCashflows, positions, type Database } from "@tego/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { RECEIPT_ACTIVITY_TYPES } from "./receipt-activity-types";

/** An expected payment with what recording a receipt for it needs. */
export type ReceivableCashflow = {
  readonly id: string;
  readonly positionId: string;
  readonly accountId: string;
  readonly kind: string;
  readonly currency: string;
  readonly status: string;
  /** Its deposit was closed by settling a failure, so its payments are final. */
  readonly isSettled: boolean;
};

/** A receipt to append to the ledger. Amounts are decimal strings in the payment's currency. */
export type NewReceipt = {
  readonly cashflow: ReceivableCashflow;
  readonly receivedOn: IsoDate;
  readonly amount: string;
  readonly taxWithheld: string | null;
  readonly createdBy: string;
};

/** Ledger entries for received payments, scoped to one household. The ledger is append-only. */
export function createReceiptRepository(db: Database) {
  return {
    async findReceivableCashflow(
      tenantId: TenantId,
      cashflowId: string,
    ): Promise<ReceivableCashflow | undefined> {
      const [row] = await db
        .select({
          id: expectedCashflows.id,
          positionId: expectedCashflows.positionId,
          accountId: positions.accountId,
          kind: expectedCashflows.kind,
          currency: expectedCashflows.currency,
          status: expectedCashflows.status,
          isSettled: sql<boolean>`${positions.closedBySettlementId} is not null`,
        })
        .from(expectedCashflows)
        .innerJoin(positions, eq(expectedCashflows.positionId, positions.id))
        .where(
          and(
            eq(expectedCashflows.tenantId, tenantId),
            eq(expectedCashflows.id, cashflowId),
            isNull(positions.deletedAt),
          ),
        )
        .limit(1);
      return row;
    },

    /** Appends the receipt (and the tax withheld, if any) linked to the expected payment, in one transaction. */
    async recordReceipt(tenantId: TenantId, receipt: NewReceipt): Promise<void> {
      const { cashflow } = receipt;
      const base = {
        tenantId,
        accountId: cashflow.accountId,
        positionId: cashflow.positionId,
        activityDate: receipt.receivedOn,
        currency: cashflow.currency,
        expectedCashflowId: cashflow.id,
        createdBy: receipt.createdBy,
      };
      await db.transaction(async (transaction) => {
        await transaction.insert(activities).values({
          ...base,
          type: cashflow.kind === "principal" ? "redemption" : "interest",
          amount: receipt.amount,
        });
        if (receipt.taxWithheld !== null) {
          await transaction
            .insert(activities)
            .values({ ...base, type: "tax_withholding", amount: receipt.taxWithheld });
        }
      });
    },

    /**
     * Undoes every receipt for an expected payment by appending a reversal for each entry not reversed yet.
     * Returns how many entries were reversed (0 if there was nothing to undo).
     */
    async reverseReceipts(
      tenantId: TenantId,
      cashflowId: string,
      reversedOn: IsoDate,
      createdBy: string,
    ): Promise<number> {
      return db.transaction(async (transaction) => {
        const open = await transaction
          .select()
          .from(activities)
          .where(
            and(
              eq(activities.tenantId, tenantId),
              eq(activities.expectedCashflowId, cashflowId),
              isNull(activities.reversesActivityId),
              inArray(activities.type, [...RECEIPT_ACTIVITY_TYPES]),
              sql`not exists (select 1 from ${activities} as reversal where reversal.reverses_activity_id = ${activities.id})`,
            ),
          );
        for (const entry of open) {
          await transaction.insert(activities).values({
            tenantId,
            accountId: entry.accountId,
            positionId: entry.positionId,
            type: entry.type,
            activityDate: reversedOn,
            amount: entry.amount,
            currency: entry.currency,
            reversesActivityId: entry.id,
            createdBy,
          });
        }
        return open.length;
      });
    },
  };
}

export type ReceiptRepository = ReturnType<typeof createReceiptRepository>;
