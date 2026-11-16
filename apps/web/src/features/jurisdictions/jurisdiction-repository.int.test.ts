// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabaseConnection, type DatabaseConnection } from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createJurisdictionRepository } from "./jurisdiction-repository";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 2,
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

describe("listJurisdictions", () => {
  it("pages by code with a cursor until the last page", async () => {
    const repository = createJurisdictionRepository(connection.db);
    const first = await repository.listJurisdictions({ limit: 1 });
    expect(first.data.map(({ code }) => code)).toEqual(["py"]);
    expect(first.nextCursor).toBe("py");
    const second = await repository.listJurisdictions({ limit: 1, cursor: first.nextCursor ?? "" });
    expect(second.data.map(({ code }) => code)).toEqual(["us"]);
    expect(second.nextCursor).toBeNull();
    const all = await repository.listJurisdictions({ limit: 50 });
    expect(all.data).toEqual([
      { code: "py", currency: "PYG", defaultLocale: "es-PY", packVersion: "0.1.0", status: "draft" },
      { code: "us", currency: "USD", defaultLocale: "en-US", packVersion: "0.1.0", status: "draft" },
    ]);
  });
});
