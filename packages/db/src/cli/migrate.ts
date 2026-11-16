// SPDX-License-Identifier: AGPL-3.0-only
/** Applies pending migrations to `DATABASE_URL`. Usage: `pnpm db:migrate` */
import { createDatabaseConnection } from "../database";
import { getDatabaseUrl } from "../env";
import { runMigrations } from "../run-migrations";

const connection = createDatabaseConnection({
  connectionString: getDatabaseUrl(process.env),
  maxConnections: 1,
});
try {
  await runMigrations(connection.db);
  process.stdout.write("Migrations applied.\n");
} finally {
  await connection.close();
}
