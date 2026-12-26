// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { redirect } from "../../i18n/navigation";
import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { readInstitutionFromForm } from "../institutions/institution-from-form";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createAccountRepository } from "./account-repository";
import {
  createAccountInputSchema,
  deleteAccountInputSchema,
  renameAccountInputSchema,
} from "./account-schemas";
import { createAccount, deleteAccount, renameAccount } from "./account-service";

/** Value of a text field, or undefined when empty. */
function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Creates an account; with "other institution", first adds that institution for the household. */
export async function createAccountAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult & { accountId?: string }> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const db = getDatabase();
  const repositories = {
    accounts: createAccountRepository(db),
    institutions: createInstitutionRepository(db),
  };

  const institution = await readInstitutionFromForm(
    context.value,
    formData,
    "institutionId",
    repositories.institutions,
  );
  if (!institution.ok) return { ok: false, code: institution.error.code };

  const input = createAccountInputSchema.safeParse({
    name: field(formData, "name"),
    kind: field(formData, "kind"),
    institutionId: institution.value,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const created = await createAccount(context.value, input.data, repositories);
  if (!created.ok) return { ok: false, code: created.error.code };
  revalidatePath("/", "layout");
  return { ok: true, accountId: created.value.accountId };
}

/** Saves an account's new name. */
export async function renameAccountAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = renameAccountInputSchema.safeParse({
    accountId: field(formData, "id"),
    name: field(formData, "name"),
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const renamed = await renameAccount(context.value, input.data, createAccountRepository(getDatabase()));
  if (!renamed.ok) return { ok: false, code: renamed.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Deletes an account without products, then goes home. */
export async function deleteAccountAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const { locale } = getLocaleFromForm(formData);
  const input = deleteAccountInputSchema.safeParse({ accountId: field(formData, "id") });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const deleted = await deleteAccount(context.value, input.data, createAccountRepository(getDatabase()));
  if (!deleted.ok) return { ok: false, code: deleted.error.code };
  revalidatePath("/", "layout");
  redirect({ href: "/", locale });
  return { ok: true };
}
