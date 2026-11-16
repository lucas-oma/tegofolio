// SPDX-License-Identifier: AGPL-3.0-only
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { createJurisdictionRepository } from "../../../../features/jurisdictions/jurisdiction-repository";
import { listJurisdictions } from "../../../../features/jurisdictions/jurisdiction-service";
import { respondWithError, respondWithJson } from "../../../../server/api/api-response";
import { paginationQuerySchema } from "../../../../server/api/pagination";
import { getDatabase } from "../../../../server/database";

export const dynamic = "force-dynamic";

/** `GET /api/v1/jurisdictions?cursor=&limit=` */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = uuidv7();
  const query = paginationQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!query.success) {
    return respondWithError(
      {
        code: "invalid_request",
        details: { issues: query.error.issues.map((issue) => issue.path.join(".")) },
      },
      requestId,
    );
  }
  const page = await listJurisdictions(query.data, createJurisdictionRepository(getDatabase()));
  return page.ok ? respondWithJson(page.value, requestId) : respondWithError(page.error, requestId);
}
