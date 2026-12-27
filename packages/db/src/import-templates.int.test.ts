// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseConnection, type DatabaseConnection } from "./database";
import { runMigrations } from "./run-migrations";
import { importTemplates, tenants } from "./schema";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 2,
  });
  await runMigrations(connection.db);
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

async function createHousehold(): Promise<TenantId> {
  const id = parseEntityId("tenant", uuidv7());
  if (!id.ok) throw new Error("id");
  await connection.db
    .insert(tenants)
    .values({ id: id.value, name: "Household", slug: id.value, createdAt: new Date() });
  return id.value;
}

/** The rule of the database that refused a template; `undefined` if it was saved. */
async function save(template: typeof importTemplates.$inferInsert): Promise<string | undefined> {
  try {
    await connection.db.insert(importTemplates).values(template);
    return undefined;
  } catch (error: unknown) {
    if (!(error instanceof DrizzleQueryError)) throw error;
    const { cause } = error;
    return cause !== undefined && "constraint" in cause ? String(cause.constraint) : "unknown";
  }
}

describe("import templates (ADR-0039)", () => {
  it("one name per household; another household can use it too", async () => {
    const template = { name: "My broker", kind: "deposits", mapping: { columns: {} } };
    const tenantId = await createHousehold();
    expect(await save({ ...template, tenantId })).toBeUndefined();
    expect(await save({ ...template, tenantId })).toBe("import_templates_tenant_id_name_unique");
    expect(await save({ ...template, tenantId: await createHousehold() })).toBeUndefined();
  });

  it("refuses an unknown kind, a blank or very long name, and a match that isn't an object", async () => {
    const template = { tenantId: await createHousehold(), name: "Bank", kind: "deposits", mapping: {} };
    expect(await save({ ...template, kind: "other" })).toBe("import_templates_kind_check");
    expect(await save({ ...template, name: "  " })).toBe("import_templates_name_check");
    expect(await save({ ...template, name: "x".repeat(81) })).toBe("import_templates_name_check");
    expect(await save({ ...template, mapping: [] })).toBe("import_templates_mapping_check");
  });

  it("goes away with its household", async () => {
    const tenantId = await createHousehold();
    await save({ tenantId, name: "Bank", kind: "investments", mapping: {} });
    await connection.db.delete(tenants).where(eq(tenants.id, tenantId));
    expect(
      await connection.db.select().from(importTemplates).where(eq(importTemplates.tenantId, tenantId)),
    ).toEqual([]);
  });
});
