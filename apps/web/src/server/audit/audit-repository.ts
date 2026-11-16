// SPDX-License-Identifier: AGPL-3.0-only
import { auditEvents, type Database, type JsonValue } from "@tego/db";

/** One audit log entry. `action` is a `snake_case` code; `metadata` holds ids and codes only (no PII). */
export type AuditEventInput = {
  readonly tenantId: string | null;
  readonly userId: string | null;
  readonly action: string;
  readonly entityType?: string;
  readonly entityId?: string;
  readonly metadata?: Readonly<Record<string, JsonValue>>;
};

/** Appends an entry to the audit log. Entries are never updated. */
export async function recordAuditEvent(db: Database, event: AuditEventInput): Promise<void> {
  await db.insert(auditEvents).values({
    tenantId: event.tenantId,
    userId: event.userId,
    action: event.action,
    entityType: event.entityType ?? null,
    entityId: event.entityId ?? null,
    metadata: event.metadata ?? {},
  });
}
