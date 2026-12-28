// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import { createDatabaseConnection, tenants, users, type DatabaseConnection } from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createCalendarRepository } from "../fixed-income/calendar-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createRetirementPlanRepository } from "./retirement-plan-repository";
import { createRetirementPlanSchema } from "./retirement-plan-schemas";
import {
  deleteRetirementPlan,
  isPlanOver,
  saveRetirementPlan,
  simulateRetirementPlan,
} from "./retirement-plan-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}
const AS_OF = isoDate("2026-12-24");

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

async function createHousehold(name: string): Promise<TenantContext> {
  const userId = uuidv7();
  const tenantId = parseEntityId("tenant", uuidv7());
  if (!tenantId.ok) throw new Error("id");
  await connection.db.insert(users).values({ id: userId, name, email: `${userId}@example.org` });
  await connection.db
    .insert(tenants)
    .values({ id: tenantId.value, name, slug: tenantId.value, createdAt: new Date() });
  return { userId, userName: name, tenantId: tenantId.value, role: "owner" };
}

async function openAccount(
  context: TenantContext,
  name: string,
  institutionId: string | null,
): Promise<string> {
  const account = await createAccount(
    context,
    { name, kind: institutionId === null ? "cash" : "bank", institutionId: institutionId ?? undefined },
    {
      accounts: createAccountRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
    },
  );
  if (!account.ok) throw new Error(account.error.code);
  return account.value.accountId;
}

async function addMoney(
  context: TenantContext,
  accountId: string,
  principalAmount: string,
  options: { readonly name?: string; readonly currency?: string; readonly instrumentType?: string } = {},
): Promise<void> {
  const input = addBalanceInputSchema.parse({
    accountId,
    instrumentType: "savings_account",
    name: "Savings",
    currency: "PYG",
    asOfDate: "2026-12-01",
    principalAmount,
    ...options,
  });
  const added = await addBalance(context, input, {
    accounts: createAccountRepository(connection.db),
    balances: createBalanceRepository(connection.db),
    institutions: createInstitutionRepository(connection.db),
  });
  if (!added.ok) throw new Error(added.error.code);
}

const PLAN = {
  retirementYear: "2027",
  lastYear: "2036",
  currency: "PYG",
  yearlySpending: "100",
  yearlyIncome: "0",
  monthlySaving: "0",
  annualReturn: "0",
  annualVolatility: "0",
  inflation: "0",
};
const plans = () => createRetirementPlanRepository(connection.db);
async function savePlan(context: TenantContext, changes: Partial<typeof PLAN> = {}) {
  const input = createRetirementPlanSchema(2026).parse({ ...PLAN, ...changes });
  expect(await saveRetirementPlan(context, input, plans())).toMatchObject({ ok: true });
  const saved = await plans().findPlan(context.tenantId);
  if (saved === undefined) throw new Error("not saved");
  return saved;
}
async function simulate(context: TenantContext, changes: Partial<typeof PLAN> = {}) {
  return simulateRetirementPlan(context, await savePlan(context, changes), {
    ...createCoverageDependencies(connection.db, AS_OF),
    calendar: createCalendarRepository(connection.db),
  });
}
async function createHouseholdWith(amount: string): Promise<TenantContext> {
  const context = await createHousehold("Ana");
  await addMoney(context, await openAccount(context, "Cash", null), amount, { instrumentType: "cash" });
  return context;
}

describe("retirement plan (ADR-0041 §5)", () => {
  it("lasts while there's money, and says when it runs out", async () => {
    // Ten years of 100, from 2027 to 2036.
    const enough = await simulate(await createHouseholdWith("1000"));
    expect(enough.simulation).toMatchObject({ runs: 1000, lastingRuns: 1000, typicalEnd: undefined });
    expect(enough.simulation?.years).toHaveLength(11);
    const short = await simulate(await createHouseholdWith("999"));
    expect(short.simulation).toMatchObject({ lastingRuns: 0, typicalEnd: "2035-12-24" });
  });

  it("gives the same answer every time", async () => {
    const context = await createHouseholdWith("1000");
    const uncertain = { annualReturn: "0.05", annualVolatility: "0.12" };
    const [first, second] = [await simulate(context, uncertain), await simulate(context, uncertain)];
    expect(first.simulation?.lastingRuns).toBeGreaterThan(0);
    expect(first.simulation?.lastingRuns).toBeLessThan(1000);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it("has nothing to try without money", async () => {
    expect(await simulate(await createHousehold("Ana"))).toMatchObject({
      start: { status: "empty" },
      simulation: undefined,
    });
  });

  it("keeps one plan per household, apart from others", async () => {
    const [ana, bruno] = [await createHousehold("Ana"), await createHousehold("Bruno")];
    await savePlan(ana);
    await savePlan(bruno, { yearlySpending: "7" });
    expect((await savePlan(ana, { yearlySpending: "200" })).yearlySpending.toString()).toBe("200");
    await deleteRetirementPlan(ana, plans());
    expect(await plans().findPlan(ana.tenantId)).toBeUndefined();
    expect((await plans().findPlan(bruno.tenantId))?.yearlySpending.toString()).toBe("7");
  });

  it("is over once its last year has passed", async () => {
    const plan = await savePlan(await createHousehold("Ana"));
    expect(isPlanOver(plan, isoDate("2036-12-31"))).toBe(false);
    expect(isPlanOver(plan, isoDate("2037-01-01"))).toBe(true);
  });
});
