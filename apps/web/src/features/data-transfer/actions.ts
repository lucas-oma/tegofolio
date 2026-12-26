// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { findBusinessDayCalendar } from "@tego/db";
import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { type AppErrorCode } from "../../server/domain-error-mapping";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createDataTransferRepository } from "./data-transfer-repository";
import { importDeposits } from "./import-service";
import { type ImportPreview } from "./import-types";

/** The import form's state: a preview (or the import's outcome), or an error code to translate. */
export type ImportActionState =
  | { readonly ok: true; readonly committed: boolean; readonly preview: ImportPreview }
  | { readonly ok: false; readonly code: AppErrorCode };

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

  const db = getDatabase();
  const result = await importDeposits(
    context.value,
    { text, locale, commit },
    {
      accounts: createAccountRepository(db),
      data: createDataTransferRepository(db),
      deposits: createDepositRepository(db),
      institutions: createInstitutionRepository(db),
      cashflows: createCashflowRepository(db),
      loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
      asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
    },
  );
  if (!result.ok) return { ok: false, code: result.error.code };
  if (commit) revalidatePath("/", "layout");
  return { ok: true, committed: commit, preview: result.value };
}
