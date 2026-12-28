// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode } from "@tego/core";
import { type NextRequest, type NextResponse } from "next/server";
import { v7 as uuidv7 } from "uuid";

import { getServerEnv } from "../../../env";
import { MAX_COPY_BYTES } from "../../../features/household-copy/copy-limits";
import { loadCopy } from "../../../features/household-copy/copy-service";
import { respondWithError, respondWithJson } from "../../../server/api/api-response";
import { readBodyText } from "../../../server/api/read-json-body";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * `POST /api/household-copies`: loads a full copy as a new household (ADR-0040 §4). Only with the browser's
 * session, never an API key. A route and not a server action because those only take small bodies.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId = uuidv7();
  const context = await getRequestTenantContext();
  if (!context.ok) return respondWithError(context.error, requestId);
  // Another website can't send this type without asking first, and it's never allowed to.
  if (request.headers.get("content-type") !== "application/json") {
    return respondWithError({ code: "invalid_request" }, requestId);
  }
  const body = await readBodyText(request, MAX_COPY_BYTES);
  if (body === "too_large") return respondWithError({ code: "copy_too_large" }, requestId);
  if (body === "unreadable") return respondWithError({ code: "copy_invalid" }, requestId);
  const env = getServerEnv();
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) return respondWithError({ code: "unexpected" }, requestId);
  const loaded = await loadCopy(context.value, body.text, {
    db: getDatabase(),
    asOf: getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE }),
    baseCurrency: baseCurrency.value,
  });
  if (!loaded.ok) return respondWithError(loaded.error, requestId);
  return respondWithJson({ id: loaded.value.tenantId, name: loaded.value.name }, requestId);
}
