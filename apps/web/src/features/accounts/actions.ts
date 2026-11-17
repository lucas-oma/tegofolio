// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { revalidatePath } from "next/cache";

import { type ActionResult } from "../../server/action-result";
import { getDatabase } from "../../server/database";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { addInstitutionInputSchema } from "../institutions/institution-schemas";
import { addInstitution } from "../institutions/institution-service";
import { createAccountRepository } from "./account-repository";
import { createAccountInputSchema } from "./account-schemas";
import { createAccount } from "./account-service";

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

  let institutionId = field(formData, "institutionId");
  if (institutionId === "other") {
    const institutionInput = addInstitutionInputSchema.safeParse({
      name: field(formData, "otherName"),
      type: field(formData, "otherType"),
      jurisdictionCode: field(formData, "otherJurisdiction"),
    });
    if (!institutionInput.success) return { ok: false, code: "invalid_request" };
    const institution = await addInstitution(context.value, institutionInput.data, repositories.institutions);
    if (!institution.ok) return { ok: false, code: institution.error.code };
    institutionId = institution.value.id;
  }
  if (institutionId === "none") institutionId = undefined;

  const input = createAccountInputSchema.safeParse({
    name: field(formData, "name"),
    kind: field(formData, "kind"),
    institutionId,
  });
  if (!input.success) return { ok: false, code: "invalid_request" };
  const created = await createAccount(context.value, input.data, repositories);
  if (!created.ok) return { ok: false, code: created.error.code };
  revalidatePath("/", "layout");
  return { ok: true, accountId: created.value.accountId };
}
