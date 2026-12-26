// SPDX-License-Identifier: AGPL-3.0-only
import { ok, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type InstitutionRepository, type VisibleInstitution } from "./institution-repository";
import { type AddInstitutionInput } from "./institution-schemas";

/** Institutions the household can pick: official ones plus its own. Any member may read them. */
export async function listInstitutions(
  context: TenantContext,
  institutions: InstitutionRepository,
): Promise<Result<VisibleInstitution[], AppError>> {
  return ok(await institutions.listVisible(context.tenantId));
}

/**
 * Adds an institution missing from the official list; it's visible only to this household. One it already
 * added with the same name, type and country is used again, so sending a form twice doesn't repeat it.
 */
export async function addInstitution(
  context: TenantContext,
  input: AddInstitutionInput,
  institutions: InstitutionRepository,
): Promise<Result<VisibleInstitution, AppError>> {
  const existing = (await institutions.listVisible(context.tenantId)).find(
    ({ origin, name, type, jurisdictionCode }) =>
      origin === "user" &&
      name.toLowerCase() === input.name.toLowerCase() &&
      type === input.type &&
      jurisdictionCode === input.jurisdictionCode,
  );
  return ok(existing ?? (await institutions.createOwn(context.tenantId, input)));
}
