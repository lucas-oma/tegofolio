// SPDX-License-Identifier: AGPL-3.0-only
import { ok } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { getServerEnv } from "../../../../env";
import { toCoverageResponse } from "../../../../features/insurance-coverage/coverage-schemas";
import { getHouseholdCoverage } from "../../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import { handleApiRequest } from "../../../../server/api/handle-api-request";
import { getBusinessDate } from "../../../../server/business-date";

export const dynamic = "force-dynamic";

/** `GET /api/v1/coverage`: how much of the household's money deposit insurance covers today. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async (context, db) => {
    const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
    const coverage = await getHouseholdCoverage(context, createCoverageDependencies(db, asOf));
    return coverage.ok ? ok(toCoverageResponse(coverage.value)) : coverage;
  });
}
