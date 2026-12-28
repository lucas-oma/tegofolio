// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import { createDatabaseConnection, tenants, users, type DatabaseConnection } from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { listContributionLimits } from "@tego/jurisdictions-loader/catalog";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createOwnerRepository } from "../accounts/owner-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createContributionRepository } from "./contribution-repository";
import { contributionInputSchema, createBirthYearInputSchema } from "./contribution-schemas";
import {
  addContribution,
  deleteContribution,
  getContributionOverview,
  listLimitYears,
  setBirthYear,
  setPlanType,
} from "./contribution-service";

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

const LIMITS = listContributionLimits(["py", "us"]);
const dependencies = () => ({
  contributions: createContributionRepository(connection.db),
  owners: createOwnerRepository(connection.db),
  limits: LIMITS,
  asOf: AS_OF,
});

/** A household whose accounts are of the given plan types, owned by the one person in it. */
async function createHouseholdWith(...planTypes: readonly string[]) {
  const context = await createHousehold("Ana");
  const accountIds: string[] = [];
  for (const planType of planTypes) {
    const accountId = await openAccount(context, planType, null);
    expect(await setPlanType(context, { accountId, planType }, dependencies())).toMatchObject({ ok: true });
    accountIds.push(accountId);
  }
  const [member] = await dependencies().contributions.listMembers(context.tenantId);
  if (member === undefined) throw new Error("member");
  return { context, accountIds, memberId: member.id };
}

function contribute(
  context: TenantContext,
  accountId: string | undefined,
  householdMemberId: string,
  changes: { readonly amount?: string; readonly contributedOn?: string; readonly limitYear?: string } = {},
) {
  const input = contributionInputSchema.parse({
    accountId,
    householdMemberId,
    contributedOn: "2026-03-01",
    limitYear: "2026",
    amount: "3000",
    ...changes,
  });
  return addContribution(context, input, dependencies());
}

const describeUses = async (context: TenantContext, year = 2026) =>
  (await getContributionOverview(context, year, dependencies())).uses.map(({ limitId, room }) => [
    limitId,
    room?.contributed.toString(),
    room?.left.toString(),
    room?.excess.toString(),
  ]);

describe("contribution limits (ADR-0041 §6)", () => {
  it("adds up accounts that share a limit, and keeps others apart", async () => {
    const { context, accountIds, memberId } = await createHouseholdWith(
      "traditional_ira_us",
      "roth_ira_us",
      "plan_401k_us",
    );
    const [traditional, roth, workplace] = accountIds;
    await contribute(context, traditional, memberId);
    await contribute(context, roth, memberId, { amount: "5000" });
    await contribute(context, workplace, memberId, { amount: "1000.50" });
    expect(await describeUses(context)).toEqual([
      ["ira_limit_us", "8000", "0", "500"],
      ["elective_deferral_limit_us", "1000.5", "23499.5", "0"],
    ]);
  });

  it("counts for the year it was for, not the one of its date", async () => {
    const { context, accountIds, memberId } = await createHouseholdWith("roth_ira_us");
    await contribute(context, accountIds[0], memberId, { limitYear: "2025" });
    expect(await describeUses(context)).toEqual([["ira_limit_us", "0", "7500", "0"]]);
    // 2025's limit isn't known.
    expect(await describeUses(context, 2025)).toEqual([["ira_limit_us", undefined, undefined, undefined]]);
  });

  it("goes up with age, once the birth year is known", async () => {
    const { context, memberId } = await createHouseholdWith("roth_ira_us");
    const save = (birthYear?: string) =>
      setBirthYear(
        context,
        createBirthYearInputSchema(2026).parse({ householdMemberId: memberId, birthYear }),
        dependencies(),
      );
    await save("1976");
    expect(await describeUses(context)).toEqual([["ira_limit_us", "0", "8600", "0"]]);
    await save();
    expect(await describeUses(context)).toEqual([["ira_limit_us", "0", "7500", "0"]]);
    expect(
      createBirthYearInputSchema(2026).safeParse({ householdMemberId: memberId, birthYear: "76" }).success,
    ).toBe(false);
  });

  it("each person has their own limit", async () => {
    const { context, accountIds, memberId } = await createHouseholdWith("roth_ira_us");
    const owner = { kind: "new_member", name: "Bruno" } as const;
    const accountId = await openAccount(context, "Other", null);
    await dependencies().owners.addOwner(context.tenantId, accountId, owner);
    const members = await dependencies().contributions.listMembers(context.tenantId);
    const bruno = members.find(({ id }) => id !== memberId);
    if (bruno === undefined) throw new Error("bruno");
    expect(await describeUses(context)).toHaveLength(1);
    await contribute(context, accountIds[0], bruno.id);
    expect(await describeUses(context)).toEqual([
      ["ira_limit_us", "0", "7500", "0"],
      ["ira_limit_us", "3000", "4500", "0"],
    ]);
  });

  it("an account that isn't marked any more doesn't count, until it's marked again", async () => {
    const { context, accountIds, memberId } = await createHouseholdWith("roth_ira_us");
    const [accountId = ""] = accountIds;
    await contribute(context, accountId, memberId);
    await setPlanType(context, { accountId }, dependencies());
    expect(await describeUses(context)).toEqual([]);
    expect(await contribute(context, accountId, memberId)).toMatchObject({
      error: { code: "account_not_found" },
    });
    await setPlanType(context, { accountId, planType: "traditional_ira_us" }, dependencies());
    expect(await describeUses(context)).toEqual([["ira_limit_us", "3000", "4500", "0"]]);
  });

  it("deletes one, and refuses dates ahead, unknown plans and wrong years", async () => {
    const { context, accountIds, memberId } = await createHouseholdWith("roth_ira_us");
    const [accountId = ""] = accountIds;
    await contribute(context, accountId, memberId);
    const [use] = (await getContributionOverview(context, 2026, dependencies())).uses;
    expect(await deleteContribution(context, use?.entries[0]?.id ?? "", dependencies())).toMatchObject({
      ok: true,
    });
    expect(await describeUses(context)).toEqual([["ira_limit_us", "0", "7500", "0"]]);
    expect(await contribute(context, accountId, memberId, { contributedOn: "2026-12-25" })).toMatchObject({
      error: { code: "date_in_future" },
    });
    expect(await setPlanType(context, { accountId, planType: "other" }, dependencies())).toMatchObject({
      error: { code: "invalid_request" },
    });
    expect(() => contribute(context, accountId, memberId, { limitYear: "2024" })).toThrow();
    expect(() => contribute(context, accountId, memberId, { amount: "0" })).toThrow();
  });

  it("never touches another household", async () => {
    const ana = await createHouseholdWith("roth_ira_us");
    const bruno = await createHouseholdWith("roth_ira_us");
    const [accountId = ""] = ana.accountIds;
    await contribute(ana.context, accountId, ana.memberId);
    const [use] = (await getContributionOverview(ana.context, 2026, dependencies())).uses;
    const entryId = use?.entries[0]?.id ?? "";
    const { context } = bruno;
    expect(await contribute(context, accountId, bruno.memberId)).toMatchObject({ ok: false });
    expect(await contribute(context, bruno.accountIds[0], ana.memberId)).toMatchObject({ ok: false });
    expect(await deleteContribution(context, entryId, dependencies())).toMatchObject({ ok: false });
    expect(await setPlanType(context, { accountId }, dependencies())).toMatchObject({ ok: false });
    const birthYear = { householdMemberId: ana.memberId, birthYear: 1980 };
    expect(await setBirthYear(context, birthYear, dependencies())).toMatchObject({ ok: false });
    expect(await describeUses(ana.context)).toEqual([["ira_limit_us", "3000", "4500", "0"]]);
    expect(await describeUses(context)).toEqual([["ira_limit_us", "0", "7500", "0"]]);
  });

  it("offers this year and earlier ones with a known limit", () => {
    expect(listLimitYears(LIMITS, AS_OF)).toEqual([2026]);
    expect(listLimitYears(LIMITS, isoDate("2028-01-01"))).toEqual([2028, 2027, 2026]);
  });
});
