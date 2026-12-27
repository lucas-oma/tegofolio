// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import { z } from "zod";

import { API_KEY_LIFETIMES } from "./api-key-lifetimes";

/** Keys a person can have for one household. */
export const MAX_API_KEYS = 10;

/** What a key is allowed to do, as the sign-in library stores it. */
export const API_KEY_PERMISSIONS = { household: ["read"] };

export const createApiKeyInputSchema = z.object({
  name: z.string().trim().min(1).max(50),
  lifetimeDays: z.coerce.number().pipe(z.literal(API_KEY_LIFETIMES)),
  password: z.string().min(1).max(200),
});
export type CreateApiKeyInput = z.infer<typeof createApiKeyInputSchema>;

const metadataSchema = z.object({ tenantId: z.string() });

/** The household written in a key when it was created; `undefined` for a key without one. */
export function parseApiKeyTenantId(metadata: unknown): TenantId | undefined {
  const parsed = metadataSchema.safeParse(metadata);
  if (!parsed.success) return undefined;
  const tenantId = parseEntityId("tenant", parsed.data.tenantId);
  return tenantId.ok ? tenantId.value : undefined;
}
