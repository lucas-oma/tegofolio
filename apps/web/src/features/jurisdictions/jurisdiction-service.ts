// SPDX-License-Identifier: AGPL-3.0-only
import { ok, type Result } from "@tego/core";

import { type Page, type PaginationQuery } from "../../server/api/pagination";
import { type AppError } from "../../server/domain-error-mapping";
import { type createJurisdictionRepository } from "./jurisdiction-repository";
import { type Jurisdiction } from "./jurisdiction-schemas";

/** Lists enabled jurisdictions. Public reference data: no tenant context needed. */
export async function listJurisdictions(
  query: PaginationQuery,
  jurisdictions: ReturnType<typeof createJurisdictionRepository>,
): Promise<Result<Page<Jurisdiction>, AppError>> {
  return ok(await jurisdictions.listJurisdictions(query));
}
