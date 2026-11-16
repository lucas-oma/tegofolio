// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { idColumn } from "../columns";

/**
 * Append-only audit log of auth events and every mutation of financial data (CONTRIBUTING §6).
 *
 * `tenant_id` is nullable here, unlike in tenant-owned tables: some events (sign-in, sign-up) happen
 * before or outside a household. Rows are never updated or deleted, except when deleting an account.
 * No IP addresses or amounts are stored (PII minimization); `metadata` holds ids and codes only.
 */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: idColumn(),
    tenantId: text(),
    userId: text(),
    /** `snake_case` action code, e.g. `auth_sign_in`, `position_created`. */
    action: text().notNull(),
    entityType: text(),
    entityId: text(),
    metadata: jsonb().notNull().default({}),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_events_tenant_id_created_at_idx").on(table.tenantId, table.createdAt),
    index("audit_events_user_id_created_at_idx").on(table.userId, table.createdAt),
    check("audit_events_action_check", sql`${table.action} ~ '^[a-z][a-z0-9]*(_[a-z0-9]+)*$'`),
  ],
);
