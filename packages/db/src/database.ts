// SPDX-License-Identifier: AGPL-3.0-only
import { drizzle, type NodePgDatabase, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import { type PgDatabase } from "drizzle-orm/pg-core";
import { Pool } from "pg";

import * as schema from "./schema";

/**
 * Tego's database handle, or a transaction on it: both work the same way. Services receive it as a parameter;
 * there's no global instance.
 */
export type Database = PgDatabase<NodePgQueryResultHKT, typeof schema>;

/** The database itself, never a transaction: what migrations need. */
export type RootDatabase = NodePgDatabase<typeof schema>;

/** A database handle plus the function that closes its connections. */
export type DatabaseConnection = {
  readonly db: RootDatabase;
  readonly close: () => Promise<void>;
};

/**
 * Connects to Postgres. Only `connectionString` is needed, so the same code runs on any host (local
 * container, self-hosted, or a managed provider).
 */
export function createDatabaseConnection(options: {
  readonly connectionString: string;
  readonly maxConnections?: number;
}): DatabaseConnection {
  const pool = new Pool({ connectionString: options.connectionString, max: options.maxConnections ?? 10 });
  const db = drizzle({ client: pool, schema, casing: "snake_case" });
  return { db, close: () => pool.end() };
}
