// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  fxRates,
  goalAccounts,
  institutions,
  institutionStatusEvents,
  resolutionEvents,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount, deleteAccount } from "../accounts/account-service";
import { createOwnerRepository } from "../accounts/owner-repository";
import { addAccountOwner } from "../accounts/owner-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createGoalRepository } from "./goal-repository";
import { goalInputSchema } from "./goal-schemas";
import { deleteGoal, getGoalOverview, listGoalAccountOptions, saveGoal } from "./goal-service";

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

const repositories = () => ({
  goals: createGoalRepository(connection.db),
  accounts: createAccountRepository(connection.db),
});

const save = (
  context: TenantContext,
  name: string,
  percents: Readonly<Record<string, string>>,
  options: { readonly goalId?: string; readonly currency?: string; readonly targetAmount?: string } = {},
) =>
  saveGoal(
    context,
    {
      goalId: options.goalId,
      input: goalInputSchema.parse({
        name,
        targetAmount: options.targetAmount ?? "1000000",
        currency: options.currency ?? "PYG",
        targetDate: "2027-12-24",
        accounts: Object.entries(percents).map(([accountId, percent]) => ({ accountId, percent })),
      }),
    },
    repositories().goals,
  );

async function overview(context: TenantContext) {
  const result = await getGoalOverview(context, {
    ...createCoverageDependencies(connection.db, AS_OF),
    ...repositories(),
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
const savedFor = async (context: TenantContext, name: string) => {
  const goal = (await overview(context)).goals.find((entry) => entry.name === name);
  return goal?.result.ok === true ? goal.result.saved.amount.toString() : goal?.result;
};

describe("progress of goals (ADR-0041 §4)", () => {
  it("counts the percentage of each account, without its debts, and says how much to save", async () => {
    const context = await createHousehold("Ana");
    expect(await overview(context)).toEqual({ goals: [], leftOut: [] });
    const [first, second] = [
      await openAccount(context, "One", null),
      await openAccount(context, "Two", null),
    ];
    await addMoney(context, first, "300000");
    await addMoney(context, first, "50000", { name: "Loan", instrumentType: "liability" });
    await addMoney(context, second, "100000");
    expect(await save(context, "House", { [first]: "50", [second]: "100" })).toEqual({
      ok: true,
      value: undefined,
    });
    const { goals } = await overview(context);
    expect(goals[0]).toMatchObject({ name: "House", accountNames: [{ name: "One" }, { name: "Two" }] });
    const result = goals[0]?.result;
    if (result?.ok !== true || result.progress.status !== "saving") throw new Error("no progress");
    expect(result.saved.amount.toString()).toBe("250000");
    expect(result.progress.monthsLeft).toBe(12);
    expect(result.progress.monthlySaving.toString()).toBe("62500");
  });

  it("asks for less when a return is expected, and forgets it when it's emptied", async () => {
    const context = await createHousehold("Return");
    const goal = {
      name: "House",
      targetAmount: "1000000",
      currency: "PYG",
      targetDate: "2027-12-24",
      accounts: [],
    };
    const { goals } = repositories();
    const monthly = async () => {
      const result = (await overview(context)).goals[0]?.result;
      return result?.ok === true && result.progress.status === "saving"
        ? result.progress.monthlySaving.toFixed(0)
        : undefined;
    };
    await saveGoal(context, { input: goalInputSchema.parse({ ...goal, annualReturnPercent: "6" }) }, goals);
    const [stored] = await goals.listGoals(context.tenantId);
    expect(stored?.annualReturn?.toString()).toBe("0.06");
    // 1,000,000 / ((1.06 − 1) / (1.06^(1/12) − 1)).
    expect(await monthly()).toBe("81126");
    await saveGoal(context, { goalId: stored?.id, input: goalInputSchema.parse(goal) }, goals);
    expect(await monthly()).toBe("83333");
  });

  it("works with nothing saved, no accounts, or no products at all", async () => {
    const context = await createHousehold("Empty");
    await save(context, "Trip", {});
    expect(await savedFor(context, "Trip")).toBe("0");
  });

  it("counts only the household's part of a shared account", async () => {
    const context = await createHousehold("Eva");
    const accountId = await openAccount(context, "Shared", null);
    await addMoney(context, accountId, "300000");
    const added = await addAccountOwner(
      context,
      { kind: "external", accountId, name: "Friend" },
      createOwnerRepository(connection.db),
    );
    if (!added.ok) throw new Error(added.error.code);
    await save(context, "House", { [accountId]: "50" });
    expect(await savedFor(context, "House")).toBe("75000");
  });

  it("converts to the goal's currency, in either direction, or says which rate is missing", async () => {
    const context = await createHousehold("Leo");
    const accountId = await openAccount(context, "Mixed", null);
    await addMoney(context, accountId, "700000");
    await addMoney(context, accountId, "100", { name: "Dollars", currency: "USD" });
    await save(context, "In dollars", { [accountId]: "50" }, { currency: "USD", targetAmount: "1000" });
    await save(context, "In guaranies", { [accountId]: "50" });
    expect(await savedFor(context, "In dollars")).toEqual({ ok: false, missingRates: ["PYG"] });
    expect(await savedFor(context, "In guaranies")).toEqual({ ok: false, missingRates: ["USD"] });
    await connection.db.insert(fxRates).values({
      origin: "manual",
      source: "manual",
      tenantId: context.tenantId,
      base: "USD",
      quote: "PYG",
      rateDate: "2026-12-01",
      rate: "7000",
    });
    expect(await savedFor(context, "In guaranies")).toBe("700000");
    expect(Number(await savedFor(context, "In dollars"))).toBeCloseTo(100, 8);
  });

  it("doesn't count money at a failed institution, and names it", async () => {
    const context = await createHousehold("Failure");
    const { tenantId } = context;
    const [institution] = await connection.db
      .insert(institutions)
      .values({ origin: "user", tenantId, jurisdictionCode: "py", name: "Failed", type: "bank" })
      .returning();
    if (institution === undefined) throw new Error("institution");
    const accountId = await openAccount(context, "Failed", institution.id);
    await addMoney(context, accountId, "300000", { name: "Frozen" });
    await save(context, "House", { [accountId]: "100" });
    expect(await savedFor(context, "House")).toBe("300000");
    const effectiveDate = "2026-12-02";
    const [status] = await connection.db
      .insert(institutionStatusEvents)
      .values({ tenantId, institutionId: institution.id, status: "in_resolution", effectiveDate })
      .returning();
    if (status === undefined) throw new Error("status");
    await connection.db.insert(resolutionEvents).values({ tenantId, statusEventId: status.id });
    expect(await savedFor(context, "House")).toBe("0");
    expect((await overview(context)).leftOut).toEqual(["Frozen"]);
  });
});

describe("saving goals", () => {
  it("never counts more than all of an account between goals", async () => {
    const context = await createHousehold("Mia");
    const accountId = await openAccount(context, "One", null);
    await save(context, "House", { [accountId]: "60" });
    expect(await save(context, "Trip", { [accountId]: "40.01" })).toMatchObject({
      error: { code: "account_over_assigned" },
    });
    expect((await save(context, "Trip", { [accountId]: "40" })).ok).toBe(true);
    const { goals } = repositories();
    const house = (await goals.listGoals(context.tenantId)).find(({ name }) => name === "House");
    if (house === undefined) throw new Error("goal");
    // A goal's own part doesn't count against it when it's corrected.
    const [free] = await listGoalAccountOptions(context, repositories(), house.id);
    expect(free?.freePercent.toString()).toBe("60");
    expect((await save(context, "House", { [accountId]: "55" }, { goalId: house.id })).ok).toBe(true);
    expect((await goals.listGoals(context.tenantId)).map(({ accounts }) => accounts.length)).toEqual([1, 1]);
  });

  it("holds when two goals are saved at the same moment", async () => {
    const context = await createHousehold("Race");
    const accountId = await openAccount(context, "One", null);
    const results = await Promise.all(["A", "B"].map((name) => save(context, name, { [accountId]: "60" })));
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
  });

  it("refuses a repeated name, even when correcting another goal", async () => {
    const context = await createHousehold("Names");
    await save(context, "House", {});
    await save(context, "Trip", {});
    expect(await save(context, "House", {})).toMatchObject({ error: { code: "goal_name_taken" } });
    const trip = (await repositories().goals.listGoals(context.tenantId)).find(({ name }) => name === "Trip");
    if (trip === undefined) throw new Error("goal");
    expect(await save(context, "House", {}, { goalId: trip.id })).toMatchObject({
      error: { code: "goal_name_taken" },
    });
    expect((await save(context, "Trip", {}, { goalId: trip.id })).ok).toBe(true);
  });

  it("can't use another household's accounts or change its goals", async () => {
    const [ana, bruno] = [await createHousehold("Ana"), await createHousehold("Bruno")];
    const accountId = await openAccount(ana, "One", null);
    await save(ana, "House", { [accountId]: "10" });
    const [house] = await repositories().goals.listGoals(ana.tenantId);
    if (house === undefined) throw new Error("goal");
    expect(await save(bruno, "Mine", { [accountId]: "10" })).toMatchObject({
      error: { code: "account_not_found" },
    });
    expect(await save(bruno, "Mine", {}, { goalId: house.id })).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await deleteGoal(bruno, { goalId: house.id }, repositories().goals)).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await repositories().goals.listGoals(bruno.tenantId)).toEqual([]);
    expect(await repositories().goals.listGoals(ana.tenantId)).toHaveLength(1);
  });

  it("forgets an account that's deleted, and deleting a goal frees its accounts", async () => {
    const context = await createHousehold("Delete");
    const [kept, removed] = [
      await openAccount(context, "Kept", null),
      await openAccount(context, "Removed", null),
    ];
    await save(context, "House", { [kept]: "100", [removed]: "100" });
    const deleted = await deleteAccount(context, { accountId: removed }, repositories().accounts);
    expect(deleted.ok).toBe(true);
    const [house] = await repositories().goals.listGoals(context.tenantId);
    if (house === undefined) throw new Error("goal");
    expect(house.accounts.map(({ accountId }) => accountId)).toEqual([kept]);
    expect((await deleteGoal(context, { goalId: house.id }, repositories().goals)).ok).toBe(true);
    const links = await connection.db
      .select()
      .from(goalAccounts)
      .where(eq(goalAccounts.tenantId, context.tenantId));
    expect(links).toEqual([]);
    expect(
      (await listGoalAccountOptions(context, repositories())).map((entry) => String(entry.freePercent)),
    ).toEqual(["100"]);
  });
});

describe("what a goal can be", () => {
  const goal = {
    name: "House",
    targetAmount: "1000",
    currency: "PYG",
    targetDate: "2030-12-31",
    accounts: [{ accountId: "0190a0a0-0000-7000-8000-000000000001", percent: "50" }],
  };
  it.each([
    [{ name: " " }],
    [{ targetAmount: "0" }],
    [{ targetAmount: "-5" }],
    [{ currency: "XXY" }],
    [{ annualReturnPercent: "100" }],
    [{ annualReturnPercent: "-1" }],
    [{ targetDate: "2030-02-31" }],
    [{ accounts: [{ ...goal.accounts[0], percent: "0" }] }],
    [{ accounts: [{ ...goal.accounts[0], percent: "100.5" }] }],
    [{ accounts: [...goal.accounts, ...goal.accounts] }],
  ])("refuses %j", (change) => {
    expect(goalInputSchema.safeParse(goal).success).toBe(true);
    expect(goalInputSchema.safeParse({ ...goal, ...change }).success).toBe(false);
  });
});
