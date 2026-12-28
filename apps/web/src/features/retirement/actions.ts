// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { parsePercent } from "../projection/projection-assumptions";
import { createRetirementPlanRepository } from "./retirement-plan-repository";
import { createRetirementPlanSchema } from "./retirement-plan-schemas";
import { deleteRetirementPlan, saveRetirementPlan } from "./retirement-plan-service";

/** Saves the plan. Amounts and percentages left empty are zero. */
export async function saveRetirementPlanAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const amount = (name: string) =>
    text(name) === "" ? "0" : parseLocalizedDecimal(text(name), formatLocale);
  const rate = (name: string) => {
    const parsed = parsePercent(text(name), formatLocale);
    return parsed === "invalid" ? undefined : (parsed?.toFixed() ?? "0");
  };
  const values = {
    yearlySpending: amount("yearlySpending"),
    yearlyIncome: amount("yearlyIncome"),
    monthlySaving: amount("monthlySaving"),
    annualReturn: rate("annualReturn"),
    annualVolatility: rate("annualVolatility"),
    inflation: rate("inflation"),
  };
  if (Object.values(values).includes(undefined)) return { ok: false, code: "invalid_amount" };
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const input = createRetirementPlanSchema(Number(today.slice(0, 4))).safeParse({
    ...values,
    retirementYear: text("retirementYear"),
    lastYear: text("lastYear"),
    currency: text("currency"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const plans = createRetirementPlanRepository(getDatabase());
  const saved = await saveRetirementPlan(context.value, input.data, plans);
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Deletes the plan. */
export async function deleteRetirementPlanAction(): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const deleted = await deleteRetirementPlan(context.value, createRetirementPlanRepository(getDatabase()));
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
