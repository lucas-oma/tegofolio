// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type Household, type HouseholdRepository } from "./household-repository";

/** The caller's current household. Any member may read it. */
export async function getCurrentHousehold(
  context: TenantContext,
  households: HouseholdRepository,
): Promise<Result<Household, AppError>> {
  const household = await households.findHousehold(context.tenantId);
  return household === undefined ? err({ code: "no_active_tenant" }) : ok(household);
}
