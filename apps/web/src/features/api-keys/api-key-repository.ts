// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { apiKeys, auditEvents, type Database } from "@tego/db";
import { and, desc, eq, sql } from "drizzle-orm";

import { type ApiKeyAccess } from "./api-key-options";
import { parseApiKeyAccess } from "./api-key-schemas";

/** A key as listed to the person who created it. The key itself can't be shown again. */
export type ApiKeySummary = {
  readonly id: string;
  readonly name: string;
  /** Its first characters. */
  readonly start: string;
  readonly access: ApiKeyAccess;
  readonly createdAt: Date;
  readonly expiresAt: Date | null;
  readonly lastUsedAt: Date | null;
};

/** A person's keys for one household. The sign-in library creates and checks them. */
export function createApiKeyRepository(db: Database) {
  const isOwn = (tenantId: TenantId, userId: string) =>
    and(eq(apiKeys.referenceId, userId), sql`${apiKeys.metadata}::jsonb ->> 'tenantId' = ${tenantId}`);
  return {
    async listApiKeys(tenantId: TenantId, userId: string): Promise<ApiKeySummary[]> {
      const rows = await db
        .select({
          id: apiKeys.id,
          name: apiKeys.name,
          start: apiKeys.start,
          permissions: apiKeys.permissions,
          createdAt: apiKeys.createdAt,
          expiresAt: apiKeys.expiresAt,
          lastUsedAt: apiKeys.lastRequest,
        })
        .from(apiKeys)
        .where(isOwn(tenantId, userId))
        .orderBy(desc(apiKeys.createdAt));
      return rows.map(({ permissions, ...row }) => ({
        ...row,
        name: row.name ?? "",
        start: row.start ?? "",
        access: parseApiKeyAccess(permissions === null ? null : JSON.parse(permissions)) ?? "read",
      }));
    },

    /** Deletes a key, which stops working at once. `false` if it isn't the person's or the household's. */
    async deleteApiKey(tenantId: TenantId, userId: string, apiKeyId: string): Promise<boolean> {
      return db.transaction(async (transaction) => {
        const deleted = await transaction
          .delete(apiKeys)
          .where(and(isOwn(tenantId, userId), eq(apiKeys.id, apiKeyId)))
          .returning({ id: apiKeys.id });
        if (deleted.length === 0) return false;
        await transaction.insert(auditEvents).values({
          tenantId,
          userId,
          action: "api_key_deleted",
          entityType: "api_key",
          entityId: apiKeyId,
        });
        return true;
      });
    },
  };
}

export type ApiKeyRepository = ReturnType<typeof createApiKeyRepository>;
