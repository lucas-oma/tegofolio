// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseConnection, type DatabaseConnection } from "./database";
import { runMigrations } from "./run-migrations";
import { accounts, contributions, householdMembers, tenants } from "./schema";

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
    .values({ tenantId, name: "IRA", kind: "bank", planType: "roth_ira_us" })
    .returning();
  if (account === undefined) throw new Error("account");
  return account.id;
}

async function createMember(tenantId: TenantId, birthYear?: number): Promise<string> {
  const [member] = await connection.db
    .insert(householdMembers)
    .values({ tenantId, displayName: "Ana", birthYear })
    .returning();
  if (member === undefined) throw new Error("member");
  return member.id;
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

describe("contributions (ADR-0041 §6)", () => {
  async function save(change: Partial<typeof contributions.$inferInsert> = {}) {
    const tenantId = await createHousehold();
    const accountId = await createAccount(tenantId);
    const householdMemberId = await createMember(tenantId);
    const row = { tenantId, accountId, householdMemberId, currency: "USD", amount: "1000" };
    const broken = await findBrokenRule(
      connection.db
        .insert(contributions)
        .values({ ...row, contributedOn: "2027-03-01", limitYear: 2027, ...change }),
    );
    return { tenantId, accountId, broken };
  }

  it("counts for its year or the one before", async () => {
    expect((await save()).broken).toBeUndefined();
    expect((await save({ limitYear: 2026 })).broken).toBeUndefined();
    expect((await save({ limitYear: 2025 })).broken).toBe("contributions_limit_year_check");
    expect((await save({ limitYear: 2028 })).broken).toBe("contributions_limit_year_check");
  });

  it.each([
    [{ amount: "0" }, "amount"],
    [{ amount: "-1" }, "amount"],
    [{ currency: "usd" }, "currency"],
  ])("refuses %j", async (change, rule) => {
    expect((await save(change)).broken).toBe(`contributions_${rule}_check`);
  });

  it("goes away with its account, which it never changes", async () => {
    const { tenantId, accountId } = await save();
    await connection.db.delete(accounts).where(eq(accounts.id, accountId));
    expect(
      await connection.db.select().from(contributions).where(eq(contributions.tenantId, tenantId)),
    ).toEqual([]);
  });

  it("a member's birth year is optional and has to make sense", async () => {
    const tenantId = await createHousehold();
    expect(await findBrokenRule(createMember(tenantId, 1977))).toBeUndefined();
    expect(await findBrokenRule(createMember(tenantId, 77))).toBe("household_members_birth_year_check");
  });
});
