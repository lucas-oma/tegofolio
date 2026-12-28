// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { parseEntityId } from "@tego/core";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { redirect } from "../../i18n/navigation";
import { type ActionResult } from "../../server/action-result";
import { getAuth } from "../../server/auth/get-auth";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { deleteHousehold } from "./household-service";
import { switchHousehold } from "./switch-household";

/** Opens one of the person's households, and goes to its home page. */
export async function openHouseholdAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const id = z.string().safeParse(formData.get("id"));
  const tenantId = id.success ? parseEntityId("tenant", id.data) : undefined;
  if (!tenantId?.ok) return { ok: false, code: "invalid_request" };
  const opened = await switchHousehold(context.value, tenantId.value);
  if (!opened.ok) return { ok: false, code: opened.error.code };
  redirect({ href: "/", locale });
  return { ok: true };
}

const deleteHouseholdInputSchema = z.object({
  id: z.string(),
  householdName: z.string().max(1_000),
  password: z.string().min(1).max(1_000),
});

/** Deletes one of the person's households for good. */
export async function deleteHouseholdAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const input = deleteHouseholdInputSchema.safeParse({
    id: formData.get("id"),
    householdName: formData.get("householdName"),
    password: formData.get("password"),
  });
  const tenantId = input.success ? parseEntityId("tenant", input.data.id) : undefined;
  if (!input.success || !tenantId?.ok) return { ok: false, code: "invalid_request" };
  const { householdName, password } = input.data;
  const deleted = await deleteHousehold(
    context.value,
    { tenantId: tenantId.value, name: householdName, password },
    { auth: getAuth(), db: getDatabase(), headers: await headers() },
  );
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  redirect({ href: "/data/households", locale });
  return { ok: true };
}
