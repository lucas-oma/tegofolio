// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { createActivityRepository } from "../../../../features/activities/activity-repository";
import { handleApiRequest } from "../../../../server/api/handle-api-request";
import { parsePagination } from "../../../../server/api/pagination";

export const dynamic = "force-dynamic";

/** `GET /api/v1/activities?cursor=&limit=`: the household's ledger, newest first. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async ({ tenantId }, db) => {
    const query = parsePagination(request.nextUrl.searchParams);
    if (!query.ok) return query;
    const page = await createActivityRepository(db).listActivities(tenantId, query.value);
    return page === undefined ? err({ code: "invalid_request", details: { issues: ["cursor"] } }) : ok(page);
  });
}
