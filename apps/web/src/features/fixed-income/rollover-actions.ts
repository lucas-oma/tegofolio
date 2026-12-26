// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { findBusinessDayCalendar } from "@tego/db";
import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { redirect } from "../../i18n/navigation";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createCashflowRepository } from "./cashflow-repository";
import { createDepositRepository } from "./deposit-repository";
import { createRolloverRepository } from "./rollover-repository";
import { rolloverInputSchema, undoRenewalInputSchema } from "./rollover-schemas";
import { renewDeposit, undoRenewal } from "./rollover-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Renews a matured deposit, then opens the new one. Amounts are typed in the user's locale. */
export async function renewDepositAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale, formatLocale } = getLocaleFromForm(formData);
  const decimals: Record<string, string> = {};
  for (const name of ["annualRatePercent", "principalAmount"]) {
    const raw = field(formData, name);
    if (raw === undefined) continue;
    const parsed = parseLocalizedDecimal(raw, formatLocale);
    if (parsed === undefined) return { ok: false, code: "invalid_amount" };
    decimals[name] = parsed;
  }
  const input = rolloverInputSchema.safeParse({
    positionId: field(formData, "positionId"),
    annualRatePercent: decimals["annualRatePercent"],
    maturityDate: field(formData, "maturityDate"),
    reinvestInterest: formData.get("reinvestInterest") === "on",
    principalAmount: decimals["principalAmount"],
    couponFrequency: field(formData, "couponFrequency"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const renewed = await renewDeposit(context.value, input.data, {
    deposits: createDepositRepository(db),
    rollovers: createRolloverRepository(db),
    cashflows: createCashflowRepository(db),
    loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  });
  if (!renewed.ok) return { ok: false, code: renewed.error.code };
  revalidatePath("/", "layout");
  redirect({ href: `/positions/${renewed.value.positionId}`, locale });
  return { ok: true };
}

/** Undoes a renewal, then opens the previous deposit. */
export async function undoRenewalAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const input = undoRenewalInputSchema.safeParse({ positionId: field(formData, "id") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const undone = await undoRenewal(context.value, input.data, {
    rollovers: createRolloverRepository(db),
    resolutions: createResolutionRepository(db),
    cashflows: createCashflowRepository(db),
    loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  });
  if (!undone.ok) return { ok: false, code: undone.error.code };
  revalidatePath("/", "layout");
  redirect({ href: `/positions/${undone.value.previousPositionId}`, locale });
  return { ok: true };
}
