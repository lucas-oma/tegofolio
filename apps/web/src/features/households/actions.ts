// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { parseEntityId } from "@tego/core";
import { z } from "zod";

import { redirect } from "../../i18n/navigation";
import { type ActionResult } from "../../server/action-result";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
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
