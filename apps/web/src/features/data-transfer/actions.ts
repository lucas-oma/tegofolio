// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { findBusinessDayCalendar } from "@tego/db";
import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { type AppErrorCode } from "../../server/domain-error-mapping";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createBalanceRepository } from "../balances/balance-repository";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createInvestmentRepository } from "../investments/investment-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createDataTransferRepository } from "./data-transfer-repository";
import {
  deleteImportTemplateInputSchema,
  importKindSchema,
  importMappingSchema,
  saveImportTemplateInputSchema,
} from "./import-schemas";
import { importDeposits } from "./import-service";
import { createImportTemplateRepository } from "./import-template-repository";
import { type ImportPreview } from "./import-types";
import { importMappedFile } from "./mapped-import-service";

/** The import form's state: a preview (or the import's outcome), or an error code to translate. */
export type ImportActionState =
  | { readonly ok: true; readonly committed: boolean; readonly preview: ImportPreview }
  | { readonly ok: false; readonly code: AppErrorCode };

function createImportDependencies() {
  const db = getDatabase();
  return {
    accounts: createAccountRepository(db),
    data: createDataTransferRepository(db),
    deposits: createDepositRepository(db),
    institutions: createInstitutionRepository(db),
    cashflows: createCashflowRepository(db),
    investments: createInvestmentRepository(db),
    balances: createBalanceRepository(db),
    resolutions: createResolutionRepository(db),
    loadCalendar: (reference: Parameters<typeof findBusinessDayCalendar>[1]) =>
      findBusinessDayCalendar(db, reference),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  };
}

/** Previews (`intent=preview`) or imports (`intent=commit`) a deposits CSV sent as text. */
export async function importDepositsAction(
  _previous: ImportActionState | null,
  formData: FormData,
): Promise<ImportActionState> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const text = formData.get("text");
  if (typeof text !== "string" || text.trim() === "") return { ok: false, code: "invalid_request" };
  const commit = formData.get("intent") === "commit";

  const result = await importDeposits(context.value, { text, locale, commit }, createImportDependencies());
  if (!result.ok) return { ok: false, code: result.error.code };
  if (commit) revalidatePath("/", "layout");
  return { ok: true, committed: commit, preview: result.value };
}

const INVALID_REQUEST = { ok: false, code: "invalid_request" } as const;

/** Enough for every field, heading and word a mapping can have. */
const MAX_MAPPING_CHARACTERS = 100_000;

/** The mapping the form sends as JSON; `undefined` if it isn't valid JSON. */
function readMapping(formData: FormData): unknown {
  const mapping = formData.get("mapping");
  if (typeof mapping !== "string" || mapping.length > MAX_MAPPING_CHARACTERS) return undefined;
  try {
    return JSON.parse(mapping);
  } catch {
    return undefined;
  }
}

/** Previews (`intent=preview`) or imports (`intent=commit`) the CSV of any bank or broker, read as the person said. */
export async function importMappedFileAction(
  _previous: ImportActionState | null,
  formData: FormData,
): Promise<ImportActionState> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const text = formData.get("text");
  const kind = importKindSchema.safeParse(formData.get("kind"));
  const mapping = importMappingSchema.safeParse(readMapping(formData));
  if (typeof text !== "string" || text.trim() === "" || !kind.success || !mapping.success) {
    return INVALID_REQUEST;
  }
  const commit = formData.get("intent") === "commit";
  const result = await importMappedFile(
    context.value,
    { text, kind: kind.data, mapping: mapping.data, locale, commit },
    createImportDependencies(),
  );
  if (!result.ok) return { ok: false, code: result.error.code };
  if (commit) revalidatePath("/", "layout");
  return { ok: true, committed: commit, preview: result.value };
}

/** Saves how a file is read, replacing the template with the same name. */
export async function saveImportTemplateAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = saveImportTemplateInputSchema.safeParse({
    name: formData.get("name"),
    kind: formData.get("kind"),
    mapping: readMapping(formData),
  });
  if (!input.success) return INVALID_REQUEST;
  await createImportTemplateRepository(getDatabase()).saveTemplate(context.value.tenantId, input.data);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Deletes a template. What was imported with it stays. */
export async function deleteImportTemplateAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = deleteImportTemplateInputSchema.safeParse({ templateId: formData.get("templateId") });
  if (!input.success) return INVALID_REQUEST;
  const templates = createImportTemplateRepository(getDatabase());
  if (!(await templates.deleteTemplate(context.value.tenantId, input.data.templateId))) {
    return { ok: false, code: "not_found" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
