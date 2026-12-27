// SPDX-License-Identifier: AGPL-3.0-only
import { type TenantId } from "@tego/core";
import { importTemplates, type Database } from "@tego/db";
import { and, asc, eq } from "drizzle-orm";

import { type ImportTemplate } from "./import-mapping";
import { importKindSchema, importMappingSchema, type SaveImportTemplateInput } from "./import-schemas";

/** Import templates, scoped to one household. */
export function createImportTemplateRepository(db: Database) {
  return {
    /** By name. One that can't be read any more is left out. */
    async listTemplates(tenantId: TenantId): Promise<ImportTemplate[]> {
      const rows = await db
        .select()
        .from(importTemplates)
        .where(eq(importTemplates.tenantId, tenantId))
        .orderBy(asc(importTemplates.name));
      return rows.flatMap(({ id, name, ...row }) => {
        const kind = importKindSchema.safeParse(row.kind);
        const mapping = importMappingSchema.safeParse(row.mapping);
        return kind.success && mapping.success ? [{ id, name, kind: kind.data, mapping: mapping.data }] : [];
      });
    },

    /** Saves a template, replacing the household's one with the same name. */
    async saveTemplate(tenantId: TenantId, template: SaveImportTemplateInput): Promise<void> {
      const { name, kind, mapping } = template;
      await db
        .insert(importTemplates)
        .values({ tenantId, name, kind, mapping })
        .onConflictDoUpdate({
          target: [importTemplates.tenantId, importTemplates.name],
          set: { kind, mapping, updatedAt: new Date() },
        });
    },

    /** Returns `false` if the household has no such template. */
    async deleteTemplate(tenantId: TenantId, templateId: string): Promise<boolean> {
      const deleted = await db
        .delete(importTemplates)
        .where(and(eq(importTemplates.tenantId, tenantId), eq(importTemplates.id, templateId)))
        .returning({ id: importTemplates.id });
      return deleted.length > 0;
    },
  };
}

export type ImportTemplateRepository = ReturnType<typeof createImportTemplateRepository>;
