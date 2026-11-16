// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/**
 * Whether the request carries `Authorization: Bearer <secret>`. Compared in constant time (on digests of
 * equal length), so response timing reveals nothing about the secret.
 */
export function isAuthorizedCronRequest(headers: Headers, secret: string): boolean {
  const header = headers.get("authorization") ?? "";
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
