// SPDX-License-Identifier: AGPL-3.0-only
import { NextResponse } from "next/server";

import { toErrorBody, toHttpStatus, type AppError } from "../domain-error-mapping";

/** Response headers every API answer carries: tenant data is never cached by shared caches (§5). */
const API_HEADERS = { "cache-control": "private, no-store" };

/** `200` with `body` as JSON. */
export function respondWithJson(body: unknown, requestId: string): NextResponse {
  return NextResponse.json(body, { headers: { ...API_HEADERS, "x-request-id": requestId } });
}

/** The standard error envelope `{ error: { code, message, details } }` with the mapped status. */
export function respondWithError(error: AppError, requestId: string): NextResponse {
  const retryAfter = error.code === "rate_limited" ? error.details?.["retryAfterSeconds"] : undefined;
  return NextResponse.json(toErrorBody(error), {
    status: toHttpStatus(error.code),
    headers: {
      ...API_HEADERS,
      "x-request-id": requestId,
      ...(typeof retryAfter === "number" ? { "retry-after": String(retryAfter) } : {}),
    },
  });
}
