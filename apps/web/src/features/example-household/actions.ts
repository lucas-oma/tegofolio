// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { type TenantId } from "@tego/core";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { getServerEnv } from "../../env";
import { redirect } from "../../i18n/navigation";
import { type ActionResult } from "../../server/action-result";
import { getAuth } from "../../server/auth/get-auth";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createExampleRepository } from "./example-repository";
import { deleteExample, openExample } from "./example-service";

const openExampleInputSchema = z.object({ jurisdictionCode: z.string().regex(/^[a-z]{2}$/) });

/** Opens a household in this session. The library checks the membership, and so does every later request. */
async function switchHousehold(tenantId: TenantId): Promise<void> {
  await getAuth().api.setActiveOrganization({
    body: { organizationId: tenantId },
    headers: await headers(),
  });
  revalidatePath("/", "layout");
}

/** Opens the person's example household, creating it the first time. */
export async function openExampleAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const input = openExampleInputSchema.safeParse({ jurisdictionCode: formData.get("jurisdictionCode") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const t = await getTranslations({ locale, namespace: "settlement.names" });
  const opened = await openExample(
    context.value,
    {
      jurisdictionCode: input.data.jurisdictionCode,
      language: locale,
      asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
      getLabels: (institution) => ({
        accountName: t("account", { institution }),
        insuredClaim: t("insured"),
        uncoveredClaim: t("uncovered"),
      }),
    },
    getDatabase(),
  );
  if (!opened.ok) return { ok: false, code: opened.error.code };
  await switchHousehold(opened.value.tenantId);
  redirect({ href: "/", locale });
  return { ok: true };
}

/** Goes back to the person's own household; the example stays. */
export async function leaveExampleAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const own = await createExampleRepository(getDatabase()).findOwnHousehold(context.value.userId);
  if (own === undefined) return { ok: false, code: "no_active_tenant" };
  await switchHousehold(own);
  redirect({ href: "/", locale });
  return { ok: true };
}

/** Deletes the example; every session that had it open goes back to the person's own household. */
export async function deleteExampleAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const deleted = await deleteExample(context.value, createExampleRepository(getDatabase()));
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  redirect({ href: "/", locale });
  return { ok: true };
}
