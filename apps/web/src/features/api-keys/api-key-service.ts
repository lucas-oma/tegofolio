// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";
import { type Database } from "@tego/db";

import { recordAuditEvent } from "../../server/audit/audit-repository";
import { confirmPassword } from "../../server/auth/confirm-password";
import { type Auth } from "../../server/auth/create-auth";
import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { createApiKeyRepository, type ApiKeyRepository } from "./api-key-repository";
import { API_KEY_PERMISSIONS, MAX_API_KEYS, type CreateApiKeyInput } from "./api-key-schemas";

const SECONDS_PER_DAY = 24 * 60 * 60;

/**
 * Creates a key for the household that's open, after checking the person's password. The key is returned only
 * here: what's stored is its hash.
 */
export async function createApiKey(
  context: TenantContext,
  input: CreateApiKeyInput,
  dependencies: { readonly auth: Auth; readonly db: Database; readonly headers: Headers },
): Promise<Result<{ readonly key: string }, AppError>> {
  const { auth, db, headers } = dependencies;
  const confirmed = await confirmPassword(
    { userId: context.userId, password: input.password, headers },
    { auth, db },
  );
  if (!confirmed.ok) return confirmed;
  const existing = await createApiKeyRepository(db).listApiKeys(context.tenantId, context.userId);
  if (existing.length >= MAX_API_KEYS) return err({ code: "too_many_api_keys" });
  const created = await auth.api.createApiKey({
    body: {
      name: input.name,
      userId: context.userId,
      expiresIn: input.lifetimeDays * SECONDS_PER_DAY,
      metadata: { tenantId: context.tenantId },
      permissions: API_KEY_PERMISSIONS[input.access],
    },
  });
  await recordAuditEvent(db, {
    tenantId: context.tenantId,
    userId: context.userId,
    action: "api_key_created",
    entityType: "api_key",
    entityId: created.id,
    metadata: { access: input.access },
  });
  return ok({ key: created.key });
}

/** Deletes one of the person's keys for the household that's open. */
export async function deleteApiKey(
  context: TenantContext,
  apiKeyId: string,
  apiKeys: ApiKeyRepository,
): Promise<Result<undefined, AppError>> {
  const isDeleted = await apiKeys.deleteApiKey(context.tenantId, context.userId, apiKeyId);
  return isDeleted ? ok(undefined) : err({ code: "not_found" });
}
