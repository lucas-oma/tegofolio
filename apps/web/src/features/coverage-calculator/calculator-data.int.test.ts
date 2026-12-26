// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  fxRates,
  institutions,
  loadInsuranceRules,
  tenants,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { parseInsuranceRules, type InsuranceRulesData } from "@tego/jurisdictions-schema";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, expect, it } from "vitest";

import { loadCalculatorData } from "./calculator-repository";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}
const AS_OF = isoDate("2026-12-26");

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 4,
  });
  await runMigrations(connection.db);
  const packs = await loadJurisdictionRegistry({});
  if (!packs.ok) throw new Error("invalid packs");
  await seedReferenceData(connection.db, packs.value);
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

it("sends the same rules the app uses, even after travelling as JSON", async () => {
  const data = await loadCalculatorData(connection.db, { jurisdictionCodes: ["py", "us"], asOf: AS_OF });
  const travelled = JSON.parse(JSON.stringify(data.rules)) as InsuranceRulesData;
  const received = parseInsuranceRules(travelled);
  expect(received).toEqual(await loadInsuranceRules(connection.db));
  expect(received.schemes.length).toBeGreaterThan(0);
});

it("never sends a household's own institutions or rates", async () => {
  const tenantId = uuidv7();
  await connection.db
    .insert(tenants)
    .values({ id: tenantId, name: "Ana", slug: tenantId, createdAt: new Date() });
  await connection.db
    .insert(institutions)
    .values({ origin: "user", tenantId, jurisdictionCode: "py", name: "Secret Bank", type: "bank" });
  const pair = { base: "USD", quote: "PYG" };
  await connection.db.insert(fxRates).values([
    { ...pair, origin: "provider", source: "official", rateDate: "2026-12-23", rate: "6900" },
    { ...pair, origin: "provider", source: "official", rateDate: "2026-12-24", rate: "7000" },
    { ...pair, origin: "provider", source: "official", rateDate: "2026-12-27", rate: "7100" },
    { ...pair, origin: "manual", tenantId, source: "manual", rateDate: "2026-12-26", rate: "1" },
  ]);

  const data = await loadCalculatorData(connection.db, { jurisdictionCodes: ["py"], asOf: AS_OF });
  expect(data.institutions.length).toBeGreaterThan(0);
  expect(data.institutions.every(({ jurisdiction }) => jurisdiction === "py")).toBe(true);
  expect(JSON.stringify(data)).not.toContain("Secret Bank");
  expect(data.rates).toHaveLength(1);
  expect(data.rates[0]).toMatchObject({ ...pair, source: "official", rateDate: "2026-12-24" });
});
