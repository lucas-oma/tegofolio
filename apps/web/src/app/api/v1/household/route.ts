// SPDX-License-Identifier: AGPL-3.0-only
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { createHouseholdRepository } from "../../../../features/households/household-repository";
import { getCurrentHousehold } from "../../../../features/households/household-service";
import { respondWithError, respondWithJson } from "../../../../server/api/api-response";
import { getAuth } from "../../../../server/auth/get-auth";
import { getDatabase } from "../../../../server/database";
import { resolveTenantContext } from "../../../../server/tenant-context";

export const dynamic = "force-dynamic";

/** `GET /api/v1/household`: the caller's active household. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = uuidv7();
  const households = createHouseholdRepository(getDatabase());
  const context = await resolveTenantContext({ auth: getAuth(), households, headers: request.headers });
  if (!context.ok) return respondWithError(context.error, requestId);
  const household = await getCurrentHousehold(context.value, households);
  return household.ok
    ? respondWithJson(
        { id: household.value.tenantId, name: household.value.name, role: context.value.role },
        requestId,
      )
    : respondWithError(household.error, requestId);
}
