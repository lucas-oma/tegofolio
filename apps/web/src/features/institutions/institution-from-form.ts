// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository } from "./institution-repository";
import { addInstitutionInputSchema } from "./institution-schemas";
import { addInstitution } from "./institution-service";

/** Value of a text field, or undefined when empty. */
function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/**
 * The institution chosen in a form's `name` field; "other" adds the one typed in the form for the household.
 * `undefined` when none was chosen.
 */
export async function readInstitutionFromForm(
  context: TenantContext,
  formData: FormData,
  name: string,
  institutions: InstitutionRepository,
): Promise<Result<string | undefined, AppError>> {
  const chosen = field(formData, name);
  if (chosen !== "other") return ok(chosen === "none" ? undefined : chosen);
  const input = addInstitutionInputSchema.safeParse({
    name: field(formData, "otherName"),
    type: field(formData, "otherType"),
    jurisdictionCode: field(formData, "otherJurisdiction"),
  });
  if (!input.success) return err({ code: "invalid_request" });
  const added = await addInstitution(context, input.data, institutions);
  return added.ok ? ok(added.value.id) : added;
}
