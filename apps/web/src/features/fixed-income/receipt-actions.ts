// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { findBusinessDayCalendar } from "@tego/db";
import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createCashflowRepository } from "./cashflow-repository";
import { createReceiptRepository } from "./receipt-repository";
import { recordReceiptInputSchema } from "./receipt-schemas";
import { recordPaymentReceived, undoPaymentReceived } from "./receipt-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function receiptDependencies() {
  const db = getDatabase();
  return {
    receipts: createReceiptRepository(db),
    cashflows: createCashflowRepository(db),
    loadCalendar: (reference: Parameters<typeof findBusinessDayCalendar>[1]) =>
      findBusinessDayCalendar(db, reference),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  };
}

/** Records money received against an expected payment. Amounts are typed in the user's locale. */
export async function recordReceiptAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const amounts: Record<string, string> = {};
  for (const name of ["amount", "taxWithheld"]) {
    const raw = field(formData, name);
    if (raw === undefined) continue;
    const parsed = parseLocalizedDecimal(raw, formatLocale);
    if (parsed === undefined) return { ok: false, code: "invalid_amount" };
    amounts[name] = parsed;
  }
  const input = recordReceiptInputSchema.safeParse({
    cashflowId: field(formData, "cashflowId"),
    receivedOn: field(formData, "receivedOn"),
    ...amounts,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const recorded = await recordPaymentReceived(context.value, input.data, receiptDependencies());
  if (!recorded.ok) return { ok: false, code: recorded.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Undoes the receipts recorded for an expected payment (appends reversals). */
export async function undoReceiptAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const undone = await undoPaymentReceived(
    context.value,
    { cashflowId: field(formData, "cashflowId") ?? "" },
    receiptDependencies(),
  );
  if (!undone.ok) return { ok: false, code: undone.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
