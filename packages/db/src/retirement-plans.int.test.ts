// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseConnection, type DatabaseConnection } from "./database";
import { runMigrations } from "./run-migrations";
import { retirementPlans, tenants } from "./schema";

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

/** The rule of the database that refused a row; `undefined` if it was saved. */
async function findBrokenRule(insert: PromiseLike<unknown>): Promise<string | undefined> {
  try {
    await insert;
    return undefined;
  } catch (error: unknown) {
    if (!(error instanceof DrizzleQueryError)) throw error;
    const { cause } = error;
    return cause !== undefined && "constraint" in cause ? String(cause.constraint) : "unknown";
  }
}

describe("retirement plans (ADR-0041 §5)", () => {
  const plan = {
    retirementYear: 2047,
    lastYear: 2080,
    currency: "PYG",
    yearlySpending: "120000000",
    yearlyIncome: "0",
    monthlySaving: "5000000",
    annualReturn: "0.08",
    annualVolatility: "0.12",
    inflation: "0.04",
  };
  const save = (row: typeof retirementPlans.$inferInsert) =>
    findBrokenRule(connection.db.insert(retirementPlans).values(row));

  it("one per household", async () => {
    const tenantId = await createHousehold();
    expect(await save({ ...plan, tenantId })).toBeUndefined();
    expect(await save({ ...plan, tenantId })).toBe("retirement_plans_pkey");
    expect(await save({ ...plan, tenantId: await createHousehold() })).toBeUndefined();
  });

  it.each([
    [{ lastYear: 2046 }, "years"],
    [{ retirementYear: 20470, lastYear: 20800 }, "years"],
    [{ yearlySpending: "0" }, "amounts"],
    [{ yearlyIncome: "-1" }, "amounts"],
    [{ monthlySaving: "-1" }, "amounts"],
    [{ annualReturn: "-1" }, "rates"],
    [{ annualReturn: "1" }, "rates"],
    [{ annualVolatility: "-0.01" }, "rates"],
    [{ inflation: "1" }, "rates"],
    [{ currency: "pyg" }, "currency"],
  ])("refuses %j", async (change, rule) => {
    const tenantId = await createHousehold();
    expect(await save({ ...plan, ...change, tenantId })).toBe(`retirement_plans_${rule}_check`);
  });

  it("goes away with its household", async () => {
    const tenantId = await createHousehold();
    await save({ ...plan, tenantId });
    await connection.db.delete(tenants).where(eq(tenants.id, tenantId));
    expect(
      await connection.db.select().from(retirementPlans).where(eq(retirementPlans.tenantId, tenantId)),
    ).toEqual([]);
  });
});
