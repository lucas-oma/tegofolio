// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";

import { checkInValues } from "../check-values";
import { idColumn, tenantIdColumn, timestampColumns } from "../columns";
import { tenants } from "./auth";

/** What the rows of an imported file are: deposits, what's held today, or purchases, sales and dividends. */
export const IMPORT_KINDS = ["deposits", "investments", "investment_entries"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/**
 * How a household reads one bank's or broker's CSV, saved to use again (ADR-0039). It never holds rows of the
 * file. Deleting one changes nothing that was imported with it.
 */
export const importTemplates = pgTable(
  "import_templates",
  {
    id: idColumn(),
    tenantId: tenantIdColumn().references(() => tenants.id, { onDelete: "cascade" }),
    name: text().notNull(),
    kind: text().notNull(),
    /** Which column is which, what its words mean, and how it writes dates and numbers. */
    mapping: jsonb().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("import_templates_kind_check", table.kind, IMPORT_KINDS),
    check(
      "import_templates_name_check",
      sql`btrim(${table.name}) <> '' and char_length(${table.name}) <= 80`,
    ),
    check("import_templates_mapping_check", sql`jsonb_typeof(${table.mapping}) = 'object'`),
    // Starts with the tenant, so it's also the index to list a household's templates.
    unique("import_templates_tenant_id_name_unique").on(table.tenantId, table.name),
  ],
);
