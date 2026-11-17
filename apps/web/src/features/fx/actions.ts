// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createFxRateRepository } from "./fx-rate-repository";
import { setManualRateInputSchema } from "./fx-schemas";
import { setManualRate } from "./fx-service";

/** Saves the household's manual exchange rate for a date. */
export async function setManualRateAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const rawRate = formData.get("rate");
  const rate =
    typeof rawRate === "string"
      ? parseLocalizedDecimal(rawRate, getLocaleFromForm(formData).formatLocale)
      : undefined;
  if (rate === undefined) return { ok: false, code: "invalid_amount" };
  const input = setManualRateInputSchema.safeParse({
    base: formData.get("base"),
    quote: formData.get("quote"),
    rateDate: formData.get("rateDate"),
    rate,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const saved = await setManualRate(context.value, input.data, createFxRateRepository(getDatabase()));
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
