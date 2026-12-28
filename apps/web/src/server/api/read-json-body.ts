// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";

import { type AppError } from "../domain-error-mapping";

/** Far more than any entry needs; larger bodies are refused without reading them whole. */
export const MAX_BODY_BYTES = 10_000;

/** The request's text; `too_large` as soon as it goes over `maxBytes`, `unreadable` if it isn't UTF-8. */
export async function readBodyText(
  request: Request,
  maxBytes: number,
): Promise<{ readonly text: string } | "too_large" | "unreadable"> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return "too_large";
  if (request.body === null) return "unreadable";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > maxBytes) return "too_large";
    chunks.push(chunk);
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)) };
  } catch {
    return "unreadable";
  }
}

/** The request's JSON, or `invalid_request` if it isn't JSON or is too large. */
export async function readJsonBody(request: Request): Promise<Result<unknown, AppError>> {
  const invalid = err({ code: "invalid_request", details: { issues: ["body"] } } as const);
  const body = await readBodyText(request, MAX_BODY_BYTES);
  if (typeof body === "string") return invalid;
  try {
    const json: unknown = JSON.parse(body.text);
    return ok(json);
  } catch {
    return invalid;
  }
}
