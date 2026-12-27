// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";
import { z } from "zod";

import { parseApiKeyTenantId } from "../../features/api-keys/api-key-schemas";
import { type HouseholdRepository } from "../../features/households/household-repository";
import { type Auth } from "../auth/create-auth";
import { type AppError } from "../domain-error-mapping";
import { resolveTenantContext, type TenantContext } from "../tenant-context";

const rateLimitDetailsSchema = z.object({ tryAgainIn: z.number().positive() });

/**
 * Who is calling the public API: a key in `Authorization: Bearer`, or a browser session. When the header is
 * there only the key counts, so a wrong key never falls back to the session.
 *
 * The household comes from the key, never from the request, and membership is checked every time (ADR-0040 §1).
 */
export async function resolveApiContext(options: {
  readonly auth: Auth;
  readonly households: HouseholdRepository;
  readonly headers: Headers;
}): Promise<Result<TenantContext, AppError>> {
  const authorization = options.headers.get("authorization");
  if (authorization === null) return resolveTenantContext(options);
  const key = /^Bearer (\w{1,200})$/i.exec(authorization)?.[1];
  if (key === undefined) return err({ code: "unauthenticated" });

  const verified = await options.auth.api.verifyApiKey({ body: { key } });
  if (!verified.valid || verified.key === null) {
    if (verified.error?.code !== "RATE_LIMITED") return err({ code: "unauthenticated" });
    const details = rateLimitDetailsSchema.safeParse(
      "details" in verified.error ? verified.error.details : undefined,
    );
    const milliseconds = details.success ? details.data.tryAgainIn : 60_000;
    return err({ code: "rate_limited", details: { retryAfterSeconds: Math.ceil(milliseconds / 1000) } });
  }
  const tenantId = parseApiKeyTenantId(verified.key.metadata);
  if (tenantId === undefined || verified.key.permissions?.["household"]?.includes("read") !== true) {
    return err({ code: "forbidden" });
  }
  const userId = verified.key.referenceId;
  const member = await options.households.findMember(tenantId, userId);
  return member === undefined ? err({ code: "forbidden" }) : ok({ userId, tenantId, ...member });
}
