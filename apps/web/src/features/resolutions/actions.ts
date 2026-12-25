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
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createResolutionRepository } from "./resolution-repository";
import { markInstitutionStatusInputSchema, retractInstitutionStatusInputSchema } from "./resolution-schemas";
import { markInstitutionStatus, retractInstitutionStatus } from "./resolution-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Marks an institution's status for the household. Exchange rates come as one field per currency. */
export async function markInstitutionStatusAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const exchangeRates: { base: string; quote: string | undefined; rate: string }[] = [];
  for (const base of formData.getAll("rateCurrency")) {
    if (typeof base !== "string") continue;
    const raw = field(formData, `rate-${base}`);
    if (raw === undefined) continue;
    const rate = parseLocalizedDecimal(raw, formatLocale);
    if (rate === undefined) return { ok: false, code: "invalid_amount" };
    exchangeRates.push({ base, quote: field(formData, "quoteCurrency"), rate });
  }
  const input = markInstitutionStatusInputSchema.safeParse({
    institutionId: field(formData, "institutionId"),
    status: field(formData, "status"),
    effectiveDate: field(formData, "effectiveDate"),
    note: field(formData, "note"),
    acquirerInstitutionId: field(formData, "acquirerInstitutionId"),
    exchangeRates,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const marked = await markInstitutionStatus(context.value, input.data, {
    institutions: createInstitutionRepository(db),
    resolutions: createResolutionRepository(db),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  });
  if (!marked.ok) return { ok: false, code: marked.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Undoes one of the household's own markings. */
export async function retractInstitutionStatusAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = retractInstitutionStatusInputSchema.safeParse({ eventId: field(formData, "eventId") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const resolutions = createResolutionRepository(getDatabase());
  const retracted = await retractInstitutionStatus(context.value, input.data.eventId, resolutions);
  if (!retracted.ok) return { ok: false, code: retracted.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
