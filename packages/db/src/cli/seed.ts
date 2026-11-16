// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Loads the enabled jurisdiction packs into the reference tables. Idempotent.
 * Usage: `pnpm db:seed` (packs from ENABLED_JURISDICTIONS, default: all packs found)
 */
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";

import { createDatabaseConnection } from "../database";
import { getDatabaseUrl } from "../env";
import { seedReferenceData } from "../seed-reference-data";

const enabled = process.env["ENABLED_JURISDICTIONS"]
  ?.split(",")
  .map((code) => code.trim())
  .filter(Boolean);
const loaded = await loadJurisdictionRegistry(enabled === undefined ? {} : { codes: enabled });
if (!loaded.ok) {
  process.stderr.write("Packs are invalid; run `pnpm packs:validate` for details.\n");
  process.exit(1);
}

const connection = createDatabaseConnection({
  connectionString: getDatabaseUrl(process.env),
  maxConnections: 1,
});
try {
  const summary = await seedReferenceData(connection.db, loaded.value);
  process.stdout.write(`Seeded reference data: ${JSON.stringify(summary)}\n`);
} finally {
  await connection.close();
}
