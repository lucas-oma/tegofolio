// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, err, ok, parseEntityId, parseIsoDate, type IsoDate, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type CashflowRepository } from "./cashflow-repository";
import { syncPositionCashflows, type CalendarLoader } from "./cashflow-service";
import { type ReceiptRepository } from "./receipt-repository";
import { type RecordReceiptInput } from "./receipt-schemas";

type ReceiptDependencies = {
  readonly receipts: ReceiptRepository;
  readonly cashflows: CashflowRepository;
  readonly loadCalendar: CalendarLoader;
  /** Today's business date: receipts can't be dated later. */
  readonly asOf: IsoDate;
};

async function reconcile(context: TenantContext, positionId: string, dependencies: ReceiptDependencies) {
  return syncPositionCashflows(
    { tenantId: context.tenantId, positionId, asOf: dependencies.asOf },
    { cashflows: dependencies.cashflows, loadCalendar: dependencies.loadCalendar },
  );
}

/**
 * Records money received against an expected payment: an `interest` entry for a coupon or `redemption` for
 * the principal, plus `tax_withholding` when tax was withheld. Then the payment's status is reconciled
 * (paid, or partial if less arrived). The ledger is append-only; corrections go through
 * {@link undoPaymentReceived}.
 */
export async function recordPaymentReceived(
  context: TenantContext,
  input: RecordReceiptInput,
  dependencies: ReceiptDependencies,
): Promise<Result<{ readonly positionId: string }, AppError>> {
  const cashflow = await dependencies.receipts.findReceivableCashflow(context.tenantId, input.cashflowId);
  if (cashflow === undefined) return err({ code: "payment_not_found" });
  if (cashflow.isSettled) return err({ code: "already_settled" });
  if (cashflow.status === "cancelled") return err({ code: "payment_cancelled" });
  const receivedOn = parseIsoDate(input.receivedOn);
  if (!receivedOn.ok) return err({ code: "invalid_request" });
  if (receivedOn.value > dependencies.asOf) return err({ code: "receipt_in_future" });
  const amount = new Decimal(input.amount);
  const tax = input.taxWithheld === undefined ? undefined : new Decimal(input.taxWithheld);
  if (amount.lessThanOrEqualTo(0) || tax?.isNegative() === true) return err({ code: "invalid_request" });

  await dependencies.receipts.recordReceipt(context.tenantId, {
    cashflow,
    receivedOn: receivedOn.value,
    amount: amount.toFixed(),
    taxWithheld: tax === undefined || tax.isZero() ? null : tax.toFixed(),
    createdBy: context.userId,
  });
  const reconciled = await reconcile(context, cashflow.positionId, dependencies);
  if (!reconciled.ok) return reconciled;
  return ok({ positionId: cashflow.positionId });
}

/** Undoes what was recorded as received for a payment by appending reversals, then reconciles it again. */
export async function undoPaymentReceived(
  context: TenantContext,
  input: { readonly cashflowId: string },
  dependencies: ReceiptDependencies,
): Promise<Result<{ readonly positionId: string }, AppError>> {
  const cashflowId = parseEntityId("expected_cashflow", input.cashflowId);
  if (!cashflowId.ok) return err({ code: "invalid_request" });
  const cashflow = await dependencies.receipts.findReceivableCashflow(context.tenantId, cashflowId.value);
  if (cashflow === undefined) return err({ code: "payment_not_found" });
  if (cashflow.isSettled) return err({ code: "already_settled" });
  await dependencies.receipts.reverseReceipts(
    context.tenantId,
    cashflow.id,
    dependencies.asOf,
    context.userId,
  );
  const reconciled = await reconcile(context, cashflow.positionId, dependencies);
  if (!reconciled.ok) return reconciled;
  return ok({ positionId: cashflow.positionId });
}
