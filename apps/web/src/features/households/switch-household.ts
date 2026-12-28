// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { type Result, type TenantId } from "@tego/core";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { getAuth } from "../../server/auth/get-auth";
import { getDatabase } from "../../server/database";
import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { createHouseholdRepository } from "./household-repository";
import { openHousehold } from "./household-service";

/** Opens a household in the current session, from a server action. */
export async function switchHousehold(
  context: TenantContext,
  tenantId: TenantId,
): Promise<Result<undefined, AppError>> {
  const opened = await openHousehold(context, tenantId, {
    auth: getAuth(),
    households: createHouseholdRepository(getDatabase()),
    headers: await headers(),
  });
  revalidatePath("/", "layout");
  return opened;
}
