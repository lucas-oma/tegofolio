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
import { createAccountRepository } from "../accounts/account-repository";
import { readInstitutionFromForm } from "../institutions/institution-from-form";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCashflowRepository } from "./cashflow-repository";
import { createDepositRepository } from "./deposit-repository";
import { addDepositInputSchema } from "./deposit-schemas";
import { addDeposit } from "./deposit-service";

function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Adds a fixed-rate deposit with its terms, then opens its page. Amounts are typed in the user's locale. */
export async function addDepositAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale, formatLocale } = getLocaleFromForm(formData);

  const decimals: Record<string, string> = {};
  for (const name of [
    "principalAmount",
    "annualRatePercent",
    "penaltyRatePercent",
    "penaltyFractionPercent",
  ]) {
    const raw = field(formData, name);
    if (raw === undefined) continue;
    const parsed = parseLocalizedDecimal(raw, formatLocale);
    if (parsed === undefined) return { ok: false, code: "invalid_amount" };
    decimals[name] = parsed;
  }

  const earlyRedemptionType = field(formData, "earlyRedemptionType");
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
    principalAmount: decimals["principalAmount"],
    annualRatePercent: decimals["annualRatePercent"],
    startDate: field(formData, "startDate"),
    maturityDate: field(formData, "maturityDate"),
    couponFrequency: field(formData, "couponFrequency"),
    dayCount: field(formData, "dayCount"),
    compounding: field(formData, "compounding"),
    businessDayConvention: field(formData, "businessDayConvention"),
    earlyRedemption: {
      type: earlyRedemptionType,
      days: field(formData, "penaltyDays"),
      ratePercent: decimals["penaltyRatePercent"],
      fractionPercent: decimals["penaltyFractionPercent"],
    },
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
