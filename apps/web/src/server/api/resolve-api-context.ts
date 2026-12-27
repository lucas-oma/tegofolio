// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";
import { z } from "zod";

import { type ApiKeyAccess } from "../../features/api-keys/api-key-options";
import { parseApiKeyAccess, parseApiKeyTenantId } from "../../features/api-keys/api-key-schemas";
import { type HouseholdRepository } from "../../features/households/household-repository";
import { type Auth } from "../auth/create-auth";
import { type AppError } from "../domain-error-mapping";
import { resolveTenantContext, type TenantContext } from "../tenant-context";

const rateLimitDetailsSchema = z.object({ tryAgainIn: z.number().positive() });

type ApiCallerOptions = {
  readonly auth: Auth;
  readonly households: HouseholdRepository;
  readonly headers: Headers;
};

/** Who is writing through the API, and with which key. */
export type ApiWriterContext = TenantContext & { readonly apiKeyId: string };

/**
 * The key's household and person, and what the key can do. The household comes from the key, never from the
 * request, and membership is checked every time (ADR-0040 §1).
 */
async function resolveKey(
  authorization: string,
  { auth, households }: ApiCallerOptions,
): Promise<Result<{ readonly context: ApiWriterContext; readonly access: ApiKeyAccess }, AppError>> {
  const key = /^Bearer (\w{1,200})$/i.exec(authorization)?.[1];
  if (key === undefined) return err({ code: "unauthenticated" });

  const verified = await auth.api.verifyApiKey({ body: { key } });
  if (!verified.valid || verified.key === null) {
    if (verified.error?.code !== "RATE_LIMITED") return err({ code: "unauthenticated" });
    const details = rateLimitDetailsSchema.safeParse(
      "details" in verified.error ? verified.error.details : undefined,
    );
    const milliseconds = details.success ? details.data.tryAgainIn : 60_000;
    return err({ code: "rate_limited", details: { retryAfterSeconds: Math.ceil(milliseconds / 1000) } });
  }
  const { id: apiKeyId, referenceId: userId, metadata, permissions } = verified.key;
  const tenantId = parseApiKeyTenantId(metadata);
  const access = parseApiKeyAccess(permissions);
  if (tenantId === undefined || access === undefined) return err({ code: "forbidden" });
  const member = await households.findMember(tenantId, userId);
  return member === undefined
    ? err({ code: "forbidden" })
    : ok({ context: { userId, tenantId, apiKeyId, ...member }, access });
}

/**
 * Who is reading the public API: a key in `Authorization: Bearer`, or a browser session. When the header is
 * there only the key counts, so a wrong key never falls back to the session.
 */
export async function resolveApiReader(options: ApiCallerOptions): Promise<Result<TenantContext, AppError>> {
  const authorization = options.headers.get("authorization");
  if (authorization === null) return resolveTenantContext(options);
  const resolved = await resolveKey(authorization, options);
  return resolved.ok ? ok(resolved.value.context) : resolved;
}

/**
 * Who is writing through the public API: only a key allowed to. A session is never enough, so another website
 * can't use someone's open session to write (ADR-0040 §3).
 */
export async function resolveApiWriter(
  options: ApiCallerOptions,
): Promise<Result<ApiWriterContext, AppError>> {
  const authorization = options.headers.get("authorization");
  if (authorization === null) return err({ code: "unauthenticated" });
  const resolved = await resolveKey(authorization, options);
  if (!resolved.ok) return resolved;
  const { context, access } = resolved.value;
  return access === "read_write" ? ok(context) : err({ code: "api_key_read_only" });
}
