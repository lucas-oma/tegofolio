// SPDX-License-Identifier: AGPL-3.0-only
import { type NextRequest, type NextResponse } from "next/server";

import { getServerEnv } from "../../../../../../env";
import { postActivity } from "../../../../../../features/api-writes/api-write-service";
import { handleApiWrite } from "../../../../../../server/api/handle-api-request";
import { getBusinessDate } from "../../../../../../server/business-date";

export const dynamic = "force-dynamic";

type RouteContext = { readonly params: Promise<{ positionId: string }> };

/** `POST /api/v1/positions/<id>/activities`: something that happened to an investment. */
export async function POST(request: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const target = await params;
  return handleApiWrite(request, (context, body, db) =>
    postActivity(
      context,
      { ...target, body, idempotencyKey: request.headers.get("idempotency-key") },
      { db, asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }) },
    ),
  );
}
