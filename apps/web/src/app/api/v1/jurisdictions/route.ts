// SPDX-License-Identifier: AGPL-3.0-only
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { createJurisdictionRepository } from "../../../../features/jurisdictions/jurisdiction-repository";
import { listJurisdictions } from "../../../../features/jurisdictions/jurisdiction-service";
import { respondWithError, respondWithJson } from "../../../../server/api/api-response";
import { parsePagination } from "../../../../server/api/pagination";
import { getDatabase } from "../../../../server/database";

export const dynamic = "force-dynamic";

/** `GET /api/v1/jurisdictions?cursor=&limit=` */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId = uuidv7();
  const query = parsePagination(request.nextUrl.searchParams);
  if (!query.ok) return respondWithError(query.error, requestId);
  const page = await listJurisdictions(query.value, createJurisdictionRepository(getDatabase()));
  return page.ok ? respondWithJson(page.value, requestId) : respondWithError(page.error, requestId);
}
