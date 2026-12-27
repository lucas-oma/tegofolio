// SPDX-License-Identifier: AGPL-3.0-only
import { type NextRequest, type NextResponse } from "next/server";

import { getServerEnv } from "../../../../../../../env";
import { putBalance } from "../../../../../../../features/api-writes/api-write-service";
import { handleApiWrite } from "../../../../../../../server/api/handle-api-request";
import { getBusinessDate } from "../../../../../../../server/business-date";

export const dynamic = "force-dynamic";

type RouteContext = { readonly params: Promise<{ positionId: string; date: string }> };

/** `PUT /api/v1/positions/<id>/balances/<date>`: a product's balance on a date. */
export async function PUT(request: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const target = await params;
  return handleApiWrite(request, (context, body, db) =>
    putBalance(
      context,
      { ...target, body },
      { db, asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }) },
    ),
  );
}
