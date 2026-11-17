// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Recreates the browser tests' database from scratch (migrations + pack reference data) before Playwright
 * starts the app. Run by `pnpm test:e2e`; needs DATABASE_URL pointing at a server where its user can create
 * databases (the local dev container and the CI service both allow it).
 */
import { createDatabaseConnection } from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { sql } from "drizzle-orm";

import { toE2eDatabaseUrl } from "./e2e-database-url";

const databaseUrl = process.env["DATABASE_URL"];
if (databaseUrl === undefined) throw new Error("DATABASE_URL is required");
const e2eUrl = toE2eDatabaseUrl(databaseUrl);
const e2eName = new URL(e2eUrl).pathname.slice(1);

const admin = createDatabaseConnection({ connectionString: databaseUrl, maxConnections: 1 });
try {
  await admin.db.execute(sql.raw(`drop database if exists "${e2eName}" with (force)`));
  await admin.db.execute(sql.raw(`create database "${e2eName}"`));
} finally {
  await admin.close();
}

const e2e = createDatabaseConnection({ connectionString: e2eUrl, maxConnections: 1 });
try {
  await runMigrations(e2e.db);
  const packs = await loadJurisdictionRegistry({});
  if (!packs.ok) throw new Error("Jurisdiction packs are invalid; run `pnpm packs:validate`");
  await seedReferenceData(e2e.db, packs.value);
  process.stdout.write(`Prepared ${e2eName}\n`);
} finally {
  await e2e.close();
}
