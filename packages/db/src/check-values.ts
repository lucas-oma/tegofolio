// SPDX-License-Identifier: AGPL-3.0-only
import { sql, type SQL } from "drizzle-orm";
import { check, type AnyPgColumn } from "drizzle-orm/pg-core";

const SNAKE_CASE = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

/**
 * `CHECK (<column> IN (...))` built from a vocabulary in `@tego/core`, so the database accepts exactly the
 * values the code knows. Values are restricted to snake_case before being written into the DDL.
 */
export function checkInValues(name: string, column: AnyPgColumn, values: readonly string[]) {
  for (const value of values) {
    if (!SNAKE_CASE.test(value)) throw new Error(`Refusing non-snake_case CHECK value "${value}"`);
  }
  const list: SQL = sql.raw(values.map((value) => `'${value}'`).join(", "));
  return check(name, sql`${column} in (${list})`);
}

/** `CHECK (to IS NULL OR to >= from)` for effective-dated rows. */
export function checkDateRange(name: string, from: AnyPgColumn, to: AnyPgColumn) {
  return check(name, sql`${to} is null or ${to} >= ${from}`);
}
