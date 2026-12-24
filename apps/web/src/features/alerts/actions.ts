// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAlertRepository } from "./alert-repository";
import { setAlertThresholdsInputSchema } from "./alert-schemas";
import { setAlertThresholds } from "./alert-service";

/** Marks every open alert as read. */
export async function markAlertsReadAction(): Promise<void> {
  const context = await getRequestTenantContext();
  if (!context.ok) return;
  await createAlertRepository(getDatabase()).markAllRead(context.value.tenantId);
  revalidatePath("/", "layout");
}

/** Saves the alert thresholds; an empty field switches that alert off. */
export async function setAlertThresholdsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const readPercent = (name: string): string | null | undefined => {
    const raw = formData.get(name);
    if (typeof raw !== "string" || raw.trim() === "") return null;
    return parseLocalizedDecimal(raw, formatLocale);
  };
  const input = setAlertThresholdsInputSchema.safeParse({
    concentrationPercent: readPercent("concentrationPercent"),
    subordinatedPercent: readPercent("subordinatedPercent"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const saved = await setAlertThresholds(context.value, input.data, createAlertRepository(getDatabase()));
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
