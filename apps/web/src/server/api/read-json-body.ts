// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";

import { type AppError } from "../domain-error-mapping";

/** Far more than any entry needs; larger bodies are refused without reading them whole. */
export const MAX_BODY_BYTES = 10_000;

/** The request's JSON, or `invalid_request` if it isn't JSON or is too large. */
export async function readJsonBody(request: Request): Promise<Result<unknown, AppError>> {
  const invalid = err({ code: "invalid_request", details: { issues: ["body"] } } as const);
  if (request.body === null) return invalid;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return invalid;
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    return ok(body);
  } catch {
    return invalid;
  }
}
