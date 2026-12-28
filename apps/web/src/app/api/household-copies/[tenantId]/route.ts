// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId } from "@tego/core";
import { NextResponse, type NextRequest } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { getServerEnv } from "../../../../env";
import { downloadCopy } from "../../../../features/household-copy/copy-service";
import { respondWithError } from "../../../../server/api/api-response";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type CopyRouteContext = { readonly params: Promise<{ tenantId: string }> };

/**
 * `GET /api/household-copies/<id>`: a full copy of one of the person's households, open or not (ADR-0040 §4).
 * Only with the browser's session, never an API key.
 */
export async function GET(_request: NextRequest, { params }: CopyRouteContext): Promise<NextResponse> {
  const requestId = uuidv7();
  const context = await getRequestTenantContext();
  if (!context.ok) return respondWithError(context.error, requestId);
  const tenantId = parseEntityId("tenant", (await params).tenantId);
  if (!tenantId.ok) return respondWithError({ code: "not_found" }, requestId);
  const now = new Date();
  const copy = await downloadCopy(context.value, tenantId.value, { db: getDatabase(), now });
  if (!copy.ok) return respondWithError(copy.error, requestId);
  const day = getBusinessDate({ now, timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  return new NextResponse(copy.value.text, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="${toFileName(copy.value.name, day)}"`,
      "cache-control": "no-store",
      "x-request-id": requestId,
    },
  });
}

/** `tego-ana-benitez-2026-12-28.json`: only letters and digits every system accepts. */
function toFileName(name: string, day: string): string {
  const simple = name
    .normalize("NFD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  return ["tego", simple, day]
    .filter((part) => part !== "")
    .join("-")
    .concat(".json");
}
