// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";

import { getServerEnv } from "../../../../../env";
import { toFailureSimulationResponse } from "../../../../../features/insurance-coverage/coverage-schemas";
import { getHouseholdCoverage } from "../../../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../../../features/insurance-coverage/create-coverage-dependencies";
import { simulateInstitutionFailure } from "../../../../../features/insurance-coverage/failure-service";
import { handleApiRequest } from "../../../../../server/api/handle-api-request";
import { getBusinessDate } from "../../../../../server/business-date";

export const dynamic = "force-dynamic";

/**
 * `GET /api/v1/coverage/what-if?institutionKey=…`: what the household would get back if an institution failed
 * today. It changes nothing.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleApiRequest(request, async (context, db) => {
    const institutionKey = request.nextUrl.searchParams.get("institutionKey");
    if (institutionKey === null || institutionKey === "") {
      return err({ code: "invalid_request", details: { field: "institutionKey" } });
    }
    const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
    const coverage = await getHouseholdCoverage(context, createCoverageDependencies(db, asOf));
    if (!coverage.ok) return coverage;
    const simulation = simulateInstitutionFailure(coverage.value, institutionKey);
    return simulation === undefined
      ? err({ code: "institution_not_found" })
      : ok(toFailureSimulationResponse(simulation));
  });
}
