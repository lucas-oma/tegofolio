// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { createDatabaseConnection, type Database } from "@tego/db";

import { getServerEnv } from "../env";

declare global {
  // Survives development hot reloads so each reload doesn't open a new connection pool.
  var tegoDatabase: Database | undefined;
}

/** The process-wide database handle, created on first use. Services still receive it as a parameter. */
export function getDatabase(): Database {
  globalThis.tegoDatabase ??= createDatabaseConnection({ connectionString: getServerEnv().DATABASE_URL }).db;
  return globalThis.tegoDatabase;
}
