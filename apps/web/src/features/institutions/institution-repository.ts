// SPDX-License-Identifier: AGPL-3.0-only
import { InvariantViolationError, isInstitutionType, type InstitutionType, type TenantId } from "@tego/core";
import { institutions, type Database } from "@tego/db";
import { and, asc, eq, isNull, or } from "drizzle-orm";

/** An institution as offered to a household: an official one, or one the household added. */
export type VisibleInstitution = {
  readonly id: string;
  readonly name: string;
  readonly type: InstitutionType;
  readonly jurisdictionCode: string;
  readonly origin: "pack" | "user";
};

/** Official institutions plus the household's own; never another household's (ADR-0016 rule 1). */
const visibleTo = (tenantId: TenantId) =>
  and(isNull(institutions.deletedAt), or(isNull(institutions.tenantId), eq(institutions.tenantId, tenantId)));

/** Institution data access, scoped to one household. */
export function createInstitutionRepository(db: Database) {
  return {
    async listVisible(tenantId: TenantId): Promise<VisibleInstitution[]> {
      const rows = await db
        .select()
        .from(institutions)
        .where(visibleTo(tenantId))
        .orderBy(asc(institutions.name));
      return rows.map(toVisibleInstitution);
    },

    async findVisible(tenantId: TenantId, institutionId: string): Promise<VisibleInstitution | undefined> {
      const [row] = await db
        .select()
        .from(institutions)
        .where(and(visibleTo(tenantId), eq(institutions.id, institutionId)))
        .limit(1);
      return row === undefined ? undefined : toVisibleInstitution(row);
    },

    async createOwn(
      tenantId: TenantId,
      input: { readonly name: string; readonly type: InstitutionType; readonly jurisdictionCode: string },
    ): Promise<VisibleInstitution> {
      const [row] = await db
        .insert(institutions)
        .values({
          origin: "user",
          tenantId,
          name: input.name,
          type: input.type,
          jurisdictionCode: input.jurisdictionCode,
        })
        .returning();
      if (row === undefined) throw new Error("Institution insert returned no row");
      return toVisibleInstitution(row);
    },
  };
}

export type InstitutionRepository = ReturnType<typeof createInstitutionRepository>;

function toVisibleInstitution(row: typeof institutions.$inferSelect): VisibleInstitution {
  return {
    id: row.id,
    name: row.name,
    type: toInstitutionType(row.type),
    jurisdictionCode: row.jurisdictionCode,
    origin: row.origin === "pack" ? "pack" : "user",
  };
}

/** The table's CHECK constraint guarantees a core type; anything else is a bug. */
function toInstitutionType(value: string): InstitutionType {
  if (!isInstitutionType(value)) {
    throw new InvariantViolationError(
      "unknown_institution_type",
      `Unknown institution type in database: ${value}`,
    );
  }
  return value;
}
