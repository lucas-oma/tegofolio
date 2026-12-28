// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseConnection, type DatabaseConnection } from "./database";
import { runMigrations } from "./run-migrations";
import { accounts, goalAccounts, goals, tenants } from "./schema";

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

async function createAccount(tenantId: TenantId): Promise<string> {
  const [account] = await connection.db
    .insert(accounts)
    .values({ tenantId, name: "Savings", kind: "bank" })
    .returning();
  if (account === undefined) throw new Error("account");
  return account.id;
}

async function createGoal(tenantId: TenantId): Promise<string> {
  const [goal] = await connection.db
    .insert(goals)
    .values({ ...house, tenantId })
    .returning();
  if (goal === undefined) throw new Error("goal");
  return goal.id;
}

const house = { name: "House", targetAmount: "500000000", currency: "PYG", targetDate: "2030-12-31" };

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

describe("goals (ADR-0041 §4)", () => {
  const save = (goal: typeof goals.$inferInsert) => findBrokenRule(connection.db.insert(goals).values(goal));
  const link = (row: typeof goalAccounts.$inferInsert) =>
    findBrokenRule(connection.db.insert(goalAccounts).values(row));

  it("one name per household; another household can use it too", async () => {
    const tenantId = await createHousehold();
    expect(await save({ ...house, tenantId })).toBeUndefined();
    expect(await save({ ...house, tenantId })).toBe("goals_tenant_id_name_unique");
    expect(await save({ ...house, tenantId: await createHousehold() })).toBeUndefined();
  });

  it("refuses a blank or very long name, an amount that isn't positive and an odd currency", async () => {
    const goal = { ...house, tenantId: await createHousehold() };
    expect(await save({ ...goal, name: "  " })).toBe("goals_name_check");
    expect(await save({ ...goal, name: "x".repeat(81) })).toBe("goals_name_check");
    expect(await save({ ...goal, targetAmount: "0" })).toBe("goals_target_amount_check");
    expect(await save({ ...goal, currency: "pyg" })).toBe("goals_currency_check");
    expect(await save({ ...goal, annualReturn: "-0.01" })).toBe("goals_annual_return_check");
    expect(await save({ ...goal, annualReturn: "1" })).toBe("goals_annual_return_check");
    expect(await save({ ...goal, annualReturn: "0.06" })).toBeUndefined();
  });

  it("counts an account once per goal, from more than nothing to all of it", async () => {
    const tenantId = await createHousehold();
    const row = { tenantId, goalId: await createGoal(tenantId), accountId: await createAccount(tenantId) };
    expect(await link({ ...row, percent: "0" })).toBe("goal_accounts_percent_check");
    expect(await link({ ...row, percent: "100.01" })).toBe("goal_accounts_percent_check");
    expect(await link({ ...row, percent: "100" })).toBeUndefined();
    expect(await link({ ...row, percent: "10" })).toBe("goal_accounts_goal_id_account_id_unique");
  });

  it("deleting a goal forgets which accounts counted, and keeps the accounts", async () => {
    const tenantId = await createHousehold();
    const goalId = await createGoal(tenantId);
    const accountId = await createAccount(tenantId);
    await link({ tenantId, goalId, accountId, percent: "50" });
    await connection.db.delete(goals).where(eq(goals.id, goalId));
    expect(await connection.db.select().from(goalAccounts).where(eq(goalAccounts.goalId, goalId))).toEqual(
      [],
    );
    expect(await connection.db.select().from(accounts).where(eq(accounts.id, accountId))).toHaveLength(1);
  });

  it("goes away with its household", async () => {
    const tenantId = await createHousehold();
    const row = { tenantId, goalId: await createGoal(tenantId), accountId: await createAccount(tenantId) };
    await link({ ...row, percent: "50" });
    await connection.db.delete(tenants).where(eq(tenants.id, tenantId));
    expect(await connection.db.select().from(goals).where(eq(goals.tenantId, tenantId))).toEqual([]);
    expect(
      await connection.db.select().from(goalAccounts).where(eq(goalAccounts.tenantId, tenantId)),
    ).toEqual([]);
  });
});
