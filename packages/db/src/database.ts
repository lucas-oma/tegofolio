// SPDX-License-Identifier: AGPL-3.0-only
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";

/** Tego's database handle. Services receive it as a parameter; there's no global instance. */
export type Database = NodePgDatabase<typeof schema>;

/** A database handle plus the function that closes its connections. */
export type DatabaseConnection = {
  readonly db: Database;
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
