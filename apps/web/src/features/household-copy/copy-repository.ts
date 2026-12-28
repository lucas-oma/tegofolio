// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import {
  auditEvents,
  householdMembers,
  institutions,
  institutionStatusEvents,
  insuranceSchemes,
  jurisdictions,
  resolutionEvents,
  tenantMembers,
  tenants,
  users,
  type Database,
} from "@tego/db";
import { and, eq, getTableColumns, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { type PgTable } from "drizzle-orm/pg-core";
import { v7 as uuidv7 } from "uuid";

import {
  COPY_FORMAT,
  COPY_VERSION,
  listIds,
  REFERENCES_BY_KEY,
  toDatabaseName,
  type HouseholdCopy,
  type SharedInstitution,
  type SharedResolution,
} from "./copy-format";
import {
  COPY_COLUMNS,
  COPY_TABLE_NAMES,
  COPY_TABLES,
  type CopyColumn,
  type CopyRow,
  type CopyTableName,
} from "./copy-tables";

/** Ids in a copy, and the ones their rows get here. */
export type IdMap = ReadonlyMap<string, string>;

const UUID_PATTERN = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/** Reads and writes whole households, table by table, for full copies (ADR-0040 §4). */
export function createCopyRepository(db: Database) {
  return {
    /** Everything the household has, as it was at one moment. */
    async readHousehold(tenantId: TenantId, userId: string, createdAt: Date): Promise<HouseholdCopy> {
      return db.transaction(
        async (transaction) => {
          const [household] = await transaction
            .select({ name: tenants.name })
            .from(tenants)
            .where(eq(tenants.id, tenantId));
          if (household === undefined) throw new Error("The household doesn't exist");
          const [member] = await transaction
            .select({ id: householdMembers.id })
            .from(householdMembers)
            .where(and(eq(householdMembers.tenantId, tenantId), eq(householdMembers.userId, userId)));
          const tables = new Map<CopyTableName, readonly CopyRow[]>();
          for (const name of COPY_TABLE_NAMES) tables.set(name, await readRows(transaction, name, tenantId));
          return {
            format: COPY_FORMAT,
            version: COPY_VERSION,
            createdAt: createdAt.toISOString(),
            household: { name: household.name, downloadedByMemberId: member?.id ?? null },
            shared: {
              institutions: await readSharedInstitutions(transaction, listPointedIds(tables, "institutions")),
              resolutions: await readSharedResolutions(
                transaction,
                listPointedIds(tables, "resolution_events"),
              ),
            },
            tables,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },

    /** Locks the person, so two loads at once can't go over the limit, and names what they have. */
    async lockHouseholdNames(userId: string): Promise<readonly string[]> {
      await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
      const rows = await db
        .select({ name: tenants.name })
        .from(tenantMembers)
        .innerJoin(tenants, eq(tenants.id, tenantMembers.organizationId))
        .where(and(eq(tenantMembers.userId, userId), ne(tenants.isExample, true)));
      return rows.map(({ name }) => name);
    },

    /**
     * Finds here what the copy shares with every household. Only official rows count, so a file can never
     * reach something of another household. `missing` names what this installation doesn't have.
     */
    async findShared(
      copy: HouseholdCopy,
    ): Promise<{ readonly ids: IdMap; readonly missing: readonly string[] }> {
      const ids = new Map<string, string>();
      const missing = new Set<string>();
      const findInstitution = async ({ jurisdictionCode, packKey }: Omit<SharedInstitution, "id">) => {
        const [row] = await db
          .select({ id: institutions.id })
          .from(institutions)
          .where(
            and(
              isNull(institutions.tenantId),
              eq(institutions.jurisdictionCode, jurisdictionCode),
              eq(institutions.packKey, packKey),
            ),
          );
        return row?.id;
      };
      for (const shared of copy.shared.institutions) {
        const id = await findInstitution(shared);
        if (id === undefined) missing.add(shared.name);
        else ids.set(shared.id, id);
      }
      for (const { id, institution, effectiveDate } of copy.shared.resolutions) {
        const institutionId = await findInstitution(institution);
        const [row] =
          institutionId === undefined
            ? []
            : await db
                .select({ id: resolutionEvents.id })
                .from(resolutionEvents)
                .innerJoin(
                  institutionStatusEvents,
                  eq(resolutionEvents.statusEventId, institutionStatusEvents.id),
                )
                .where(
                  and(
                    isNull(resolutionEvents.tenantId),
                    isNull(institutionStatusEvents.retractedAt),
                    eq(institutionStatusEvents.institutionId, institutionId),
                    eq(institutionStatusEvents.effectiveDate, effectiveDate),
                  ),
                );
        if (row === undefined) missing.add(`${institution.name} (${effectiveDate})`);
        else ids.set(id, row.id);
      }
      const known = new Set([
        ...(await db.select({ key: jurisdictions.code }).from(jurisdictions)).map(({ key }) => key),
        ...(await db.select({ key: insuranceSchemes.id }).from(insuranceSchemes)).map(({ key }) => key),
      ]);
      for (const table of REFERENCES_BY_KEY) {
        for (const key of listPointedIds(copy.tables, table)) if (!known.has(key)) missing.add(key);
      }
      return { ids, missing: [...missing].sort() };
    },

    /** Writes the copy as a new household of the person, with new ids for everything. */
    async writeHousehold(
      copy: HouseholdCopy,
      options: { readonly userId: string; readonly name: string; readonly sharedIds: IdMap },
    ): Promise<TenantId> {
      const { userId, name } = options;
      const tenantId = toTenantId(uuidv7());
      const createdAt = new Date();
      await db.insert(tenants).values({ id: tenantId, name, slug: `household-${tenantId}`, createdAt });
      await db
        .insert(tenantMembers)
        .values({ id: uuidv7(), organizationId: tenantId, userId, role: "owner", createdAt });
      const ids = createNewIds(copy, options.sharedIds);
      for (const [table, rows] of copy.tables) await writeRows(db, table, rows, { tenantId, ids });
      const { downloadedByMemberId } = copy.household;
      if (downloadedByMemberId !== null) {
        await db
          .update(householdMembers)
          .set({ userId })
          .where(
            and(
              eq(householdMembers.tenantId, tenantId),
              eq(householdMembers.id, ids.get(downloadedByMemberId) ?? ""),
            ),
          );
      }
      await db.insert(auditEvents).values({ tenantId, userId, action: "household_copy_loaded" });
      return tenantId;
    },
  };
}

export type CopyRepository = ReturnType<typeof createCopyRepository>;

/** How a column is read so nothing is lost: numbers and moments as text, never as a float or a `Date`. */
function toReadExpression({ column }: CopyColumn): SQL {
  switch (column.getSQLType()) {
    case "numeric(28, 10)":
      return sql`trim_scale(${column})::text`;
    case "timestamp with time zone":
      return sql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    case "date":
    case "uuid":
      return sql`${column}::text`;
    default:
      return sql`${column}`;
  }
}

async function readRows(db: Database, name: CopyTableName, tenantId: TenantId): Promise<readonly CopyRow[]> {
  const table: PgTable = COPY_TABLES[name];
  const columns = COPY_COLUMNS.get(name) ?? [];
  const selected = columns.map((entry) => sql`${toReadExpression(entry)} as ${sql.identifier(entry.key)}`);
  const order = getTableColumns(table)["id"] ?? COPY_TABLES[name].tenantId;
  const { rows } = await db.execute(
    sql`select ${sql.join(selected, sql`, `)} from ${table} where ${COPY_TABLES[name].tenantId} = ${tenantId} order by ${order}`,
  );
  return rows;
}

/** In one statement, so rows of a table that point at each other can come in any order. */
async function writeRows(
  db: Database,
  name: CopyTableName,
  rows: readonly CopyRow[],
  { tenantId, ids }: { readonly tenantId: TenantId; readonly ids: IdMap },
): Promise<void> {
  if (rows.length === 0) return;
  const table: PgTable = COPY_TABLES[name];
  const columns = COPY_COLUMNS.get(name) ?? [];
  const toNewId = (id: string): string => ids.get(id) ?? id;
  const values = rows.map((row) => ({
    tenant_id: tenantId,
    ...Object.fromEntries(
      columns.map(({ key, references }) => {
        const value = row[key];
        const isId = key === "id" || (references !== undefined && !REFERENCES_BY_KEY.has(references));
        // These keys link money to the entry that moved it, by its id.
        const hasIdInside = key === "idempotencyKey";
        const loaded =
          typeof value !== "string"
            ? value
            : isId
              ? toNewId(value)
              : hasIdInside
                ? value.replace(UUID_PATTERN, toNewId)
                : value;
        return [toDatabaseName(key), loaded];
      }),
    ),
  }));
  const names = sql.join(
    ["tenant_id", ...columns.map(({ key }) => toDatabaseName(key))].map((column) => sql.identifier(column)),
    sql`, `,
  );
  await db.execute(
    sql`insert into ${table} (${names}) select ${names} from jsonb_populate_recordset(null::${table}, ${JSON.stringify(values)}::jsonb)`,
  );
}

/** New ids in the same order as the old ones, because some lists are sorted by id. */
function createNewIds(copy: HouseholdCopy, sharedIds: IdMap): IdMap {
  const old = [...listIds(copy).values()].flat().filter((id) => !sharedIds.has(id));
  return new Map([...sharedIds, ...old.sort().map((id): [string, string] => [id, uuidv7()])]);
}

/** Which rows of a table, as named in the database, the copied ones point at. */
function listPointedIds(tables: HouseholdCopy["tables"], target: string): readonly string[] {
  const pointed = new Set<string>();
  for (const [name, rows] of tables) {
    for (const { key, references } of COPY_COLUMNS.get(name) ?? []) {
      if (references !== target) continue;
      for (const row of rows) {
        const value = row[key];
        if (typeof value === "string") pointed.add(value);
      }
    }
  }
  return [...pointed];
}

async function readSharedInstitutions(db: Database, ids: readonly string[]): Promise<SharedInstitution[]> {
  const rows = await db
    .select({
      id: institutions.id,
      jurisdictionCode: institutions.jurisdictionCode,
      packKey: institutions.packKey,
      name: institutions.name,
    })
    .from(institutions)
    .where(
      and(isNull(institutions.tenantId), isNotNull(institutions.packKey), inArray(institutions.id, [...ids])),
    )
    .orderBy(institutions.id);
  return rows.map((row) => ({ ...row, packKey: row.packKey ?? "" }));
}

async function readSharedResolutions(db: Database, ids: readonly string[]): Promise<SharedResolution[]> {
  const rows = await db
    .select({
      id: resolutionEvents.id,
      effectiveDate: institutionStatusEvents.effectiveDate,
      jurisdictionCode: institutions.jurisdictionCode,
      packKey: institutions.packKey,
      name: institutions.name,
    })
    .from(resolutionEvents)
    .innerJoin(institutionStatusEvents, eq(resolutionEvents.statusEventId, institutionStatusEvents.id))
    .innerJoin(institutions, eq(institutionStatusEvents.institutionId, institutions.id))
    .where(and(isNull(resolutionEvents.tenantId), inArray(resolutionEvents.id, [...ids])))
    .orderBy(resolutionEvents.id);
  return rows.map(({ id, effectiveDate, packKey, ...institution }) => ({
    id,
    effectiveDate,
    institution: { ...institution, packKey: packKey ?? "" },
  }));
}

function toTenantId(value: string): TenantId {
  const parsed = parseEntityId("tenant", value);
  if (!parsed.ok) throw new Error("Generated household id is invalid");
  return parsed.value;
}
