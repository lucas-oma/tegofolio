// SPDX-License-Identifier: AGPL-3.0-only
import { ok } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { createHouseholdRepository } from "../../../../features/households/household-repository";
import { getCurrentHousehold } from "../../../../features/households/household-service";
import { handleApiRequest } from "../../../../server/api/handle-api-request";

export const dynamic = "force-dynamic";

/** `GET /api/v1/household`: the caller's household. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async (context, db) => {
    const household = await getCurrentHousehold(context, createHouseholdRepository(db));
    return household.ok
      ? ok({ id: household.value.tenantId, name: household.value.name, role: context.role })
      : household;
  });
}
