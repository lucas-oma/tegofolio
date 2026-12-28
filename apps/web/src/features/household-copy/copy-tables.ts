// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseIsoDate } from "@tego/core";
import {
  accountOwners,
  accounts,
  activities,
  alertSettings,
  contributions,
  depositorExclusions,
  expectedCashflows,
  fxRates,
  goalAccounts,
  goals,
  holdingsSnapshots,
  householdMembers,
  householdSchemeAssignments,
  householdSchemes,
  importTemplates,
  institutions,
  institutionStatusEvents,
  instruments,
  positions,
  prices,
  resolutionEvents,
  resolutionExchangeRates,
  resolutionPayoutStages,
  resolutionSettlements,
  resolutionSettlementShares,
  retirementPlans,
} from "@tego/db";
import { getTableColumns } from "drizzle-orm";
import { getTableConfig, type PgColumn, type PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";

/*
 * What a full copy of a household has (ADR-0040 §4). Columns come from the database schema, so a new one is
 * never forgotten: `copy-tables.test.ts` fails until someone decides how older copies are read.
 */

/** In the order they're loaded: each one only points at those before it, or at itself. */
export const COPY_TABLES = {
  householdMembers,
  institutions,
  institutionStatusEvents,
  resolutionEvents,
  resolutionExchangeRates,
  resolutionPayoutStages,
  resolutionSettlements,
  resolutionSettlementShares,
  accounts,
  accountOwners,
  householdSchemes,
  householdSchemeAssignments,
  depositorExclusions,
  instruments,
  positions,
  holdingsSnapshots,
  fxRates,
  expectedCashflows,
  prices,
  activities,
  alertSettings,
  importTemplates,
  goals,
  goalAccounts,
  retirementPlans,
  contributions,
} as const satisfies Record<string, PgTable>;

export type CopyTableName = keyof typeof COPY_TABLES;

/** The first version of the format that has each table; 1 for the rest. Older copies are read without them. */
export const TABLE_SINCE_VERSION: Partial<Record<CopyTableName, number>> = {
  goals: 2,
  goalAccounts: 2,
  retirementPlans: 4,
  contributions: 5,
};

/** The same for columns added to a table later. Older copies are read as if they were empty. */
const COLUMN_SINCE_VERSION: Readonly<Record<string, number>> = {
  "goals.annualReturn": 3,
  "accounts.planType": 5,
  "householdMembers.birthYear": 5,
};

/** Tables of a household that a copy leaves out, and why. */
export const TABLES_LEFT_OUT: Readonly<Record<string, string>> = {
  alerts: "Worked out again from the rest when it's loaded",
  audit_events: "Belongs to the installation, and names people",
};

/** Columns about when this installation last did something, not about the household. */
const COLUMNS_LEFT_OUT: ReadonlySet<string> = new Set([
  "instruments.priceCheckedOn",
  "alertSettings.evaluatedOn",
]);

export type CopyColumn = {
  /** Its name in the file. */
  readonly key: string;
  readonly column: PgColumn;
  /** The table its ids belong to, as named in the database. */
  readonly references: string | undefined;
};

/** A row in the file. Every value was checked against its column. */
export type CopyRow = Readonly<Record<string, unknown>>;

const isCopyTableName = (name: string): name is CopyTableName => name in COPY_TABLES;

export const COPY_TABLE_NAMES: readonly CopyTableName[] = Object.keys(COPY_TABLES).filter(isCopyTableName);

function listColumns(name: CopyTableName): readonly CopyColumn[] {
  const table: PgTable = COPY_TABLES[name];
  const references = new Map(
    getTableConfig(table).foreignKeys.map((foreignKey) => {
      const { columns, foreignTable } = foreignKey.reference();
      return [columns[0], getTableConfig(foreignTable).name];
    }),
  );
  return Object.entries(getTableColumns(table)).flatMap(([key, column]) => {
    const target = references.get(column);
    // Who did it is a person of this installation: names and emails of users never leave it.
    if (key === "tenantId" || target === "users" || COLUMNS_LEFT_OUT.has(`${name}.${key}`)) return [];
    return [{ key, column, references: target }];
  });
}

export const COPY_COLUMNS: ReadonlyMap<CopyTableName, readonly CopyColumn[]> = new Map(
  COPY_TABLE_NAMES.map((name) => [name, listColumns(name)]),
);

/** A type this file doesn't know stops the build's tests, instead of being copied unchecked. */
function toValueSchema({ key, column }: CopyColumn): z.ZodType {
  const type = column.getSQLType();
  switch (type) {
    case "uuid":
      return z.uuid();
    case "text":
      return z.string();
    case "char(3)":
      return z.string().refine((value) => parseCurrencyCode(value).ok, { error: "unknown currency" });
    case "char(2)":
      return z.string().regex(/^[A-Z]{2}$/);
    case "numeric(28, 10)":
      return z.string().regex(/^-?\d{1,18}(\.\d{1,10})?$/);
    case "date":
      return z.string().refine((value) => parseIsoDate(value).ok, { error: "not a date" });
    case "timestamp with time zone":
      return z.iso.datetime({ precision: 6 });
    case "integer":
      return z.int32();
    case "boolean":
      return z.boolean();
    case "jsonb":
      return z.json();
    default:
      throw new Error(`Column ${key} has a type copies don't handle: ${type}`);
  }
}

/**
 * Checks a table's rows: exactly its columns, each with a value of its type. With the `version` of an older
 * copy, columns it didn't have are filled in as empty.
 */
export function createRowsSchema(
  name: CopyTableName,
  version = Number.POSITIVE_INFINITY,
): z.ZodType<CopyRow[]> {
  const shape = Object.fromEntries(
    (COPY_COLUMNS.get(name) ?? []).map((entry) => {
      if ((COLUMN_SINCE_VERSION[`${name}.${entry.key}`] ?? 1) > version) {
        return [entry.key, z.null().default(null)];
      }
      const schema = toValueSchema(entry);
      return [entry.key, entry.column.notNull ? schema : schema.nullable()];
    }),
  );
  return z.array(z.strictObject(shape));
}
