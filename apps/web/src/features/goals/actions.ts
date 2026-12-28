// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { redirect } from "../../i18n/navigation";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createGoalRepository } from "./goal-repository";
import { goalIdSchema, goalInputSchema } from "./goal-schemas";
import { deleteGoal, saveGoal } from "./goal-service";

const PERCENT_FIELD = "percent-";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Adds a goal, or corrects it when the form names one. An account without a percentage doesn't count. */
export async function saveGoalAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale, formatLocale } = getLocaleFromForm(formData);
  const targetAmount = parseLocalizedDecimal(field(formData, "targetAmount") ?? "", formatLocale);
  const accounts = [...formData.keys()]
    .filter((key) => key.startsWith(PERCENT_FIELD))
    .flatMap((key) => {
      const typed = field(formData, key);
      if (typed === undefined) return [];
      return [
        { accountId: key.slice(PERCENT_FIELD.length), percent: parseLocalizedDecimal(typed, formatLocale) },
      ];
    });
  if (targetAmount === undefined) return { ok: false, code: "invalid_amount" };
  const typedReturn = field(formData, "annualReturn");
  const annualReturnPercent =
    typedReturn === undefined ? undefined : parseLocalizedDecimal(typedReturn, formatLocale);
  if (typedReturn !== undefined && annualReturnPercent === undefined) {
    return { ok: false, code: "invalid_amount" };
  }
  if (accounts.some(({ percent }) => percent === undefined)) return { ok: false, code: "invalid_amount" };
  const input = goalInputSchema.safeParse({
    name: field(formData, "name"),
    targetAmount,
    currency: field(formData, "currency"),
    targetDate: field(formData, "targetDate"),
    annualReturnPercent,
    accounts,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const target = goalIdSchema.partial().safeParse({ goalId: field(formData, "goalId") });
  if (!target.success) return { ok: false, code: "invalid_request" };
  const saved = await saveGoal(
    context.value,
    { goalId: target.data.goalId, input: input.data },
    createGoalRepository(getDatabase()),
  );
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  redirect({ href: "/goals", locale });
  return { ok: true };
}

/** Deletes a goal. */
export async function deleteGoalAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = goalIdSchema.safeParse({ goalId: field(formData, "goalId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const deleted = await deleteGoal(context.value, input.data, createGoalRepository(getDatabase()));
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
