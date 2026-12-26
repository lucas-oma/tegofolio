// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { findBusinessDayCalendar } from "@tego/db";
import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { redirect } from "../../i18n/navigation";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { readInstitutionFromForm } from "../institutions/institution-from-form";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createProductRepository } from "../products/product-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createCashflowRepository } from "./cashflow-repository";
import { correctDepositTerms } from "./correct-deposit-terms";
import { createDepositRepository } from "./deposit-repository";
import { addDepositInputSchema, correctDepositTermsInputSchema } from "./deposit-schemas";
import { addDeposit } from "./deposit-service";
import { readDepositTerms, readField as field } from "./deposit-terms-from-form";

/** Adds a fixed-rate deposit with its terms, then opens its page. Amounts are typed in the user's locale. */
export async function addDepositAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale, formatLocale } = getLocaleFromForm(formData);

  const terms = readDepositTerms(formData, formatLocale);
  if (terms === undefined) return { ok: false, code: "invalid_amount" };

  const db = getDatabase();
  const institutions = createInstitutionRepository(db);
  const issuer = await readInstitutionFromForm(context.value, formData, "issuerInstitutionId", institutions);
  if (!issuer.ok) return { ok: false, code: issuer.error.code };

  // The product picker sends "<core type>" or "<core type>:<local alias>".
  const [instrumentType, aliasKey] = (field(formData, "product") ?? "").split(":");
  const input = addDepositInputSchema.safeParse({
    accountId: field(formData, "accountId"),
    instrumentType,
    aliasKey,
    name: field(formData, "name"),
    issuerInstitutionId: issuer.value,
    currency: field(formData, "currency"),
    ...terms,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };

  const added = await addDeposit(context.value, input.data, {
    accounts: createAccountRepository(db),
    institutions,
    deposits: createDepositRepository(db),
    cashflows: createCashflowRepository(db),
    loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  });
  if (!added.ok) return { ok: false, code: added.error.code };
  revalidatePath("/", "layout");
  redirect({ href: `/positions/${added.value.positionId}`, locale });
  return { ok: true };
}

/** Corrects the terms of a deposit entered with a mistake. Amounts are typed in the user's locale. */
export async function correctDepositTermsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { formatLocale } = getLocaleFromForm(formData);
  const terms = readDepositTerms(formData, formatLocale);
  if (terms === undefined) return { ok: false, code: "invalid_amount" };
  const input = correctDepositTermsInputSchema.safeParse({
    ...terms,
    positionId: field(formData, "positionId"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const db = getDatabase();
  const corrected = await correctDepositTerms(context.value, input.data, {
    products: createProductRepository(db),
    deposits: createDepositRepository(db),
    cashflows: createCashflowRepository(db),
    resolutions: createResolutionRepository(db),
    loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  });
  if (!corrected.ok) return { ok: false, code: corrected.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
