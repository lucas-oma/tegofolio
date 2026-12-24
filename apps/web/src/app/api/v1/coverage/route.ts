// SPDX-License-Identifier: AGPL-3.0-only
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { getServerEnv } from "../../../../env";
import { createHouseholdRepository } from "../../../../features/households/household-repository";
import { toCoverageResponse } from "../../../../features/insurance-coverage/coverage-schemas";
import { getHouseholdCoverage } from "../../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import { respondWithError, respondWithJson } from "../../../../server/api/api-response";
import { getAuth } from "../../../../server/auth/get-auth";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { resolveTenantContext } from "../../../../server/tenant-context";

export const dynamic = "force-dynamic";

/** `GET /api/v1/coverage`: how much of the household's money deposit insurance covers today. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = uuidv7();
  const db = getDatabase();
  const context = await resolveTenantContext({
    auth: getAuth(),
    households: createHouseholdRepository(db),
    headers: request.headers,
  });
  if (!context.ok) return respondWithError(context.error, requestId);
  const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const coverage = await getHouseholdCoverage(context.value, createCoverageDependencies(db, asOf));
  return coverage.ok
    ? respondWithJson(toCoverageResponse(coverage.value), requestId)
    : respondWithError(coverage.error, requestId);
}
