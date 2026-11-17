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

/** Adds an institution missing from the official list; it's visible only to this household. */
export async function addInstitution(
  context: TenantContext,
  input: AddInstitutionInput,
  institutions: InstitutionRepository,
): Promise<Result<VisibleInstitution, AppError>> {
  return ok(await institutions.createOwn(context.tenantId, input));
}
