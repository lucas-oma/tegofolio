// SPDX-License-Identifier: AGPL-3.0-only
import {
  parseCurrencyCode,
  parseIsoDate,
  type CurrencyCode,
  type IsoDate,
  type SchemeVersion,
  type TenantId,
} from "@tego/core";
import {
  householdSchemeAssignments,
  householdSchemes,
  parseHouseholdSchemeRules,
  serializeHouseholdSchemeRules,
  toJsonValue,
  type Database,
} from "@tego/db";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

/** Coverage a household defined itself (ADR-0030), and where it applies. */
export type StoredOwnCoverage = {
  readonly id: string;
  readonly name: string;
  readonly guarantorName: string | undefined;
  readonly guarantorInstitutionId: string | undefined;
  readonly currency: CurrencyCode;
  readonly effectiveFrom: IsoDate;
  readonly effectiveTo: IsoDate | undefined;
  readonly version: SchemeVersion;
  /** Where it's written, as typed. */
  readonly note: string | undefined;
  readonly institutionIds: readonly string[];
  readonly accountIds: readonly string[];
};

const sourceSchema = z.object({ note: z.string().optional() });

/** Own coverage data access, scoped to one household. */
export function createOwnCoverageRepository(db: Database) {
  const isOwn = (tenantId: TenantId, id: string) =>
    and(
      eq(householdSchemes.tenantId, tenantId),
      eq(householdSchemes.id, id),
      isNull(householdSchemes.deletedAt),
    );
  const toRow = (values: Omit<StoredOwnCoverage, "id">) => ({
    name: values.name,
    guarantorName: values.guarantorName ?? null,
    guarantorInstitutionId: values.guarantorInstitutionId ?? null,
    currency: values.currency,
    effectiveFrom: values.effectiveFrom,
    effectiveTo: values.effectiveTo ?? null,
    source: toJsonValue({ note: values.note }),
    ...serializeHouseholdSchemeRules(values.version),
  });
  const toAssignments = (
    tenantId: TenantId,
    householdSchemeId: string,
    { institutionIds, accountIds }: Pick<StoredOwnCoverage, "institutionIds" | "accountIds">,
  ) => [
    ...institutionIds.map((institutionId) => ({ tenantId, householdSchemeId, institutionId })),
    ...accountIds.map((accountId) => ({ tenantId, householdSchemeId, accountId })),
  ];

  return {
    /** In the order they were added, which is the order they apply in. */
    async listOwnCoverages(tenantId: TenantId): Promise<StoredOwnCoverage[]> {
      const rows = await db
        .select()
        .from(householdSchemes)
        .where(and(eq(householdSchemes.tenantId, tenantId), isNull(householdSchemes.deletedAt)))
        .orderBy(asc(householdSchemes.createdAt), asc(householdSchemes.id));
      if (rows.length === 0) return [];
      const assignments = await db
        .select()
        .from(householdSchemeAssignments)
        .where(eq(householdSchemeAssignments.tenantId, tenantId));
      return rows.map((row) => {
        const currency = parseCurrencyCode(row.currency);
        const effectiveFrom = parseIsoDate(row.effectiveFrom);
        const effectiveTo = row.effectiveTo === null ? undefined : parseIsoDate(row.effectiveTo);
        if (!currency.ok || !effectiveFrom.ok || effectiveTo?.ok === false) {
          throw new Error(`Own coverage ${row.id} has invalid stored values`);
        }
        const source = sourceSchema.safeParse(row.source);
        const own = assignments.filter(({ householdSchemeId }) => householdSchemeId === row.id);
        return {
          id: row.id,
          name: row.name,
          guarantorName: row.guarantorName ?? undefined,
          guarantorInstitutionId: row.guarantorInstitutionId ?? undefined,
          currency: currency.value,
          effectiveFrom: effectiveFrom.value,
          effectiveTo: effectiveTo?.value,
          version: parseHouseholdSchemeRules(row),
          note: source.success ? source.data.note : undefined,
          institutionIds: own.flatMap(({ institutionId }) => institutionId ?? []),
          accountIds: own.flatMap(({ accountId }) => accountId ?? []),
        };
      });
    },

    async addOwnCoverage(
      tenantId: TenantId,
      values: Omit<StoredOwnCoverage, "id">,
      createdBy: string,
    ): Promise<string> {
      return db.transaction(async (transaction) => {
        const [row] = await transaction
          .insert(householdSchemes)
          .values({ tenantId, createdBy, ...toRow(values) })
          .returning({ id: householdSchemes.id });
        if (row === undefined) throw new Error("Own coverage wasn't inserted");
        await transaction.insert(householdSchemeAssignments).values(toAssignments(tenantId, row.id, values));
        return row.id;
      });
    },

    /** Replaces everything about one, keeping its place in the order. `false` if it isn't the household's. */
    async updateOwnCoverage(
      tenantId: TenantId,
      id: string,
      values: Omit<StoredOwnCoverage, "id">,
    ): Promise<boolean> {
      return db.transaction(async (transaction) => {
        const rows = await transaction
          .update(householdSchemes)
          .set(toRow(values))
          .where(isOwn(tenantId, id))
          .returning({ id: householdSchemes.id });
        if (rows.length === 0) return false;
        await transaction
          .delete(householdSchemeAssignments)
          .where(
            and(
              eq(householdSchemeAssignments.tenantId, tenantId),
              eq(householdSchemeAssignments.householdSchemeId, id),
            ),
          );
        await transaction.insert(householdSchemeAssignments).values(toAssignments(tenantId, id, values));
        return true;
      });
    },

    /** Sets its last day. */
    async endOwnCoverage(tenantId: TenantId, id: string, effectiveTo: IsoDate): Promise<boolean> {
      const rows = await db
        .update(householdSchemes)
        .set({ effectiveTo })
        .where(isOwn(tenantId, id))
        .returning({ id: householdSchemes.id });
      return rows.length > 0;
    },

    async removeOwnCoverage(tenantId: TenantId, id: string): Promise<boolean> {
      const rows = await db
        .update(householdSchemes)
        .set({ deletedAt: new Date() })
        .where(isOwn(tenantId, id))
        .returning({ id: householdSchemes.id });
      return rows.length > 0;
    },
  };
}

export type OwnCoverageRepository = ReturnType<typeof createOwnCoverageRepository>;
