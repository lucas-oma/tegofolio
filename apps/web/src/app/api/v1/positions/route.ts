// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { getServerEnv } from "../../../../env";
import { toPositionResponses } from "../../../../features/balances/position-response";
import { getHouseholdCoverage } from "../../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import { handleApiRequest } from "../../../../server/api/handle-api-request";
import { parsePagination, toPage } from "../../../../server/api/pagination";
import { getBusinessDate } from "../../../../server/business-date";

export const dynamic = "force-dynamic";

/** `GET /api/v1/positions?cursor=&limit=`: what the household has and owes, with its value today. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async (context, db) => {
    const query = parsePagination(request.nextUrl.searchParams);
    if (!query.ok) return query;
    const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
    const coverage = await getHouseholdCoverage(context, createCoverageDependencies(db, asOf));
    if (!coverage.ok) return coverage;
    const page = toPage(toPositionResponses(coverage.value), query.value);
    return page === undefined ? err({ code: "invalid_request", details: { issues: ["cursor"] } }) : ok(page);
  });
}
