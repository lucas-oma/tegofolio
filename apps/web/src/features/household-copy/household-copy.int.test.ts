// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type TenantId } from "@tego/core";
import {
  accounts,
  activities,
  auditEvents,
  calculateJsonHash,
  contributions,
  createDatabaseConnection,
  findBusinessDayCalendar,
  householdMembers,
  institutions,
  resolutionEvents,
  resolutionPayoutStages,
  tenantMembers,
  goals,
  retirementPlans,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import { recordOfficialStatus, runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, count, eq, isNotNull, isNull, like } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { type TenantContext } from "../../server/tenant-context";
import { fillHousehold, FILLED_ON } from "../../test-support/fill-household";
import { createOwnerRepository } from "../accounts/owner-repository";
import { createReturnsRepository } from "../fixed-income/returns-repository";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { toCoverageResponse } from "../insurance-coverage/coverage-schemas";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createInvestmentRepository } from "../investments/investment-repository";
import { undoInvestmentEntry } from "../investments/investment-service";
import { getNetWorthHistory } from "../net-worth/net-worth-history-service";
import { createPerformanceRepository } from "../performance/performance-repository";
import { getPerformance } from "../performance/performance-service";
import { listStoppedDeposits } from "../resolutions/claim-payment-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createSettlementRepository } from "../resolutions/settlement-repository";
import { COPY_VERSION } from "./copy-format";
import { downloadCopy, loadCopy } from "./copy-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

const pyg = parseCurrencyCode("PYG");
if (!pyg.ok) throw new Error("PYG");
const PYG = pyg.value;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 6,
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

function toTenantId(value: string): TenantId {
  const id = parseEntityId("tenant", value);
  if (!id.ok) throw new Error("id");
  return id.value;
}

async function createPerson(name: string): Promise<TenantContext> {
  const { db } = connection;
  const userId = uuidv7();
  const tenantId = toTenantId(uuidv7());
  const createdAt = new Date();
  await db.insert(users).values({ id: userId, name, email: `${userId}@example.org` });
  await db.insert(tenants).values({ id: tenantId, name, slug: tenantId, createdAt });
  await db
    .insert(tenantMembers)
    .values({ id: uuidv7(), organizationId: tenantId, userId, role: "owner", createdAt });
  await db.insert(householdMembers).values({ tenantId, displayName: name, userId });
  return { userId, userName: name, tenantId, role: "owner" };
}

const NOW = new Date("2026-12-26T12:00:00Z");

async function download(context: TenantContext): Promise<string> {
  const copy = await downloadCopy(context, context.tenantId, { db: connection.db, now: NOW });
  if (!copy.ok) throw new Error(copy.error.code);
  return copy.value.text;
}

const load = (context: TenantContext, text: string) =>
  loadCopy(context, text, { db: connection.db, asOf: FILLED_ON, baseCurrency: PYG });

async function loadAs(context: TenantContext, text: string): Promise<TenantContext> {
  const loaded = await load(context, text);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
  return { ...context, tenantId: loaded.value.tenantId };
}

/** What the screens show: coverage, net worth over time, and how everything did. */
async function calculateAll(context: TenantContext) {
  const { db } = connection;
  const coverageDependencies = createCoverageDependencies(db, FILLED_ON);
  const coverage = await getHouseholdCoverage(context, coverageDependencies);
  if (!coverage.ok) throw new Error(coverage.error.code);
  const settlements = createSettlementRepository(db);
  const resolutions = createResolutionRepository(db);
  return {
    coverage: toCoverageResponse(coverage.value),
    history: await getNetWorthHistory(context, { ...coverageDependencies, baseCurrency: PYG, months: 12 }),
    performance: await getPerformance(
      context,
      { from: undefined, asOf: FILLED_ON },
      {
        performance: createPerformanceRepository(db),
        owners: createOwnerRepository(db),
        fxRates: createFxRateRepository(db),
        baseCurrency: PYG,
        returns: createReturnsRepository(db),
        loadCalendar: (reference) => findBusinessDayCalendar(db, reference),
        frozen: await listStoppedDeposits(context, { settlements, resolutions, asOf: FILLED_ON }),
      },
    ),
  };
}

/** The same text for the same data, whatever its ids: each one is replaced by its order of appearance. */
function withoutIds(value: unknown): string {
  const seen = new Map<string, number>();
  return JSON.stringify(value).replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => {
    if (!seen.has(id)) seen.set(id, seen.size);
    return `id-${String(seen.get(id))}`;
  });
}

const fileSchema = z.looseObject({
  version: z.number(),
  household: z.looseObject({ name: z.string() }),
  shared: z.looseObject({ institutions: z.array(z.record(z.string(), z.unknown())) }),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});
type File = z.infer<typeof fileSchema>;

/** Changes a file the way someone who knows the format would: with a checksum that matches. */
function alter(text: string, change: (file: File) => void): string {
  const { checksum: _checksum, ...file } = fileSchema.parse(JSON.parse(text));
  change(file);
  return JSON.stringify({ ...file, checksum: calculateJsonHash(file) });
}

const rowOf = (file: File, table: string, index = 0): Record<string, unknown> => {
  const row = file.tables[table]?.[index];
  if (row === undefined) throw new Error(`${table} is empty`);
  return row;
};

/** Makes a file as it was before contributions. */
function removeContributions(file: File): void {
  delete file.tables["contributions"];
  for (const row of file.tables["accounts"] ?? []) delete row["planType"];
  for (const row of file.tables["householdMembers"] ?? []) delete row["birthYear"];
}

const countHouseholds = async () => (await connection.db.select({ total: count() }).from(tenants))[0]?.total;

describe("a full copy (ADR-0040 §4)", () => {
  it("gives the same coverage, net worth, history and returns when it's loaded", async () => {
    const { db } = connection;
    const ana = await fillHousehold(db, await createPerson("Ana"));
    const text = await download(ana);
    const bruno = await createPerson("Bruno");
    const loaded = await loadAs(bruno, text);

    const [original, copied] = [await calculateAll(ana), await calculateAll(loaded)];
    expect(original.performance.gains.length).toBeGreaterThan(2);
    expect(original.history.length).toBeGreaterThan(3);
    // Institutions of the packs keep their ids; the household's own ones don't.
    expect(withoutIds(copied)).toBe(withoutIds(original));

    // Copying the loaded one gives the same file, except for ids and when a member's link was made.
    const comparable = (file: string) => {
      const { tables, household } = fileSchema.parse(JSON.parse(file));
      for (const member of tables["householdMembers"] ?? []) delete member["updatedAt"];
      return withoutIds({ tables, name: household.name });
    };
    expect(comparable(await download(loaded))).toBe(comparable(text));

    // The original wasn't touched.
    expect(await calculateAll(ana)).toEqual(original);
  });

  it("has names and amounts, but nobody's sign-in data", async () => {
    const ana = await fillHousehold(connection.db, await createPerson("Ana"));
    const text = await download(ana);
    expect(text).toContain("Everyday savings");
    expect(text).not.toContain(ana.userId);
    expect(text).not.toContain("@example.org");
    expect(text).not.toContain(ana.tenantId);
    const events = await connection.db.select().from(auditEvents).where(eq(auditEvents.userId, ana.userId));
    expect(events.map(({ action }) => action)).toContain("household_copy_downloaded");
  });

  it("makes whoever loads it the owner, in the place of who downloaded it", async () => {
    const { db } = connection;
    const ana = await fillHousehold(db, await createPerson("Ana"));
    const bruno = await createPerson("Bruno");
    const loaded = await loadAs(bruno, await download(ana));
    const people = await db
      .select()
      .from(householdMembers)
      .where(eq(householdMembers.tenantId, loaded.tenantId));
    expect(people.length).toBeGreaterThan(1);
    expect(people.filter(({ userId }) => userId !== null).map(({ displayName }) => displayName)).toEqual([
      "Ana",
    ]);
    const access = await db
      .select()
      .from(tenantMembers)
      .where(eq(tenantMembers.organizationId, loaded.tenantId));
    expect(access.map(({ userId, role }) => [userId, role])).toEqual([[bruno.userId, "owner"]]);
  });

  it("keeps an entry linked to the money it moved, so it can still be undone", async () => {
    const { db } = connection;
    const ana = await fillHousehold(db, await createPerson("Ana"));
    const loaded = await loadAs(await createPerson("Bruno"), await download(ana));
    const own = await db.select().from(activities).where(eq(activities.tenantId, loaded.tenantId));
    const purchase = own.find(
      ({ id, type }) => type === "buy" && !own.some(({ reversesActivityId }) => reversesActivityId === id),
    );
    const money = own.find(
      ({ idempotencyKey }) => idempotencyKey === `investment_entry:${purchase?.id ?? ""}`,
    );
    expect(money?.type).toBe("withdrawal");
    const undone = await undoInvestmentEntry(
      loaded,
      { positionId: purchase?.positionId ?? "", activityId: purchase?.id ?? "" },
      { investments: createInvestmentRepository(db), asOf: FILLED_ON },
    );
    expect(undone.ok).toBe(true);
    const reversals = await db
      .select()
      .from(activities)
      .where(eq(activities.reversesActivityId, money?.id ?? ""));
    expect(reversals).toHaveLength(1);
  });

  it("finds again a failure announced officially, and says when it isn't here", async () => {
    const { db } = connection;
    const effectiveDate = parseIsoDate("2026-12-01");
    if (!effectiveDate.ok) throw new Error("date");
    const official = await recordOfficialStatus(db, {
      jurisdictionCode: "py",
      packKey: "citibank",
      status: "in_resolution",
      effectiveDate: effectiveDate.value,
      sourceUrl: "https://example.org",
      asOf: FILLED_ON,
    });
    if (!("eventId" in official)) throw new Error(official.outcome);
    const [failure] = await db
      .select()
      .from(resolutionEvents)
      .where(eq(resolutionEvents.statusEventId, official.eventId));
    if (failure === undefined) throw new Error("no failure");
    const ana = await createPerson("Ana");
    await db.insert(resolutionPayoutStages).values({
      tenantId: ana.tenantId,
      resolutionEventId: failure.id,
      payableOn: "2026-12-20",
      cumulativeCeiling: "1000000",
      currency: "PYG",
    });
    const text = await download(ana);
    const loaded = await loadAs(await createPerson("Bruno"), text);
    const stages = await db
      .select()
      .from(resolutionPayoutStages)
      .where(eq(resolutionPayoutStages.tenantId, loaded.tenantId));
    expect(stages.map(({ resolutionEventId }) => resolutionEventId)).toEqual([failure.id]);

    const elsewhere = alter(text, (file) => {
      file.shared = JSON.parse(
        JSON.stringify(file.shared).replace("2026-12-01", "2026-12-02"),
      ) as File["shared"];
    });
    expect(await load(await createPerson("Carla"), elsewhere)).toMatchObject({
      ok: false,
      error: { code: "copy_needs_references", details: { missing: [expect.stringContaining("2026-12-02")] } },
    });
  });

  it("stops at five households, also with two loads at once, and never repeats a name", async () => {
    const ana = await createPerson("Ana");
    const text = await download(ana);
    for (let index = 0; index < 3; index += 1) await loadAs(ana, text);
    const results = await Promise.all([load(ana, text), load(ana, text)]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, error: { code: "too_many_households" } });
    const own = await connection.db
      .select({ name: tenants.name })
      .from(tenants)
      .innerJoin(tenantMembers, eq(tenantMembers.organizationId, tenants.id))
      .where(eq(tenantMembers.userId, ana.userId));
    expect(own.map(({ name }) => name).sort()).toEqual(["Ana", "Ana (2)", "Ana (3)", "Ana (4)", "Ana (5)"]);
  });

  it("only downloads households the person belongs to", async () => {
    const [ana, bruno] = [await createPerson("Ana"), await createPerson("Bruno")];
    expect(await downloadCopy(ana, bruno.tenantId, { db: connection.db, now: NOW })).toEqual({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("a copy from an older version", () => {
  it("version 4, from before contributions, loads without them", async () => {
    const text = await download(await fillHousehold(connection.db, await createPerson("Ana")));
    const old = alter(text, (file) => {
      file.version = 4;
      removeContributions(file);
    });
    const findLoaded = async (id: string) => ({
      amounts: await connection.db
        .select({ amount: contributions.amount })
        .from(contributions)
        .where(eq(contributions.tenantId, toTenantId(id))),
      plans: await connection.db
        .select({ planType: accounts.planType })
        .from(accounts)
        .where(and(eq(accounts.tenantId, toTenantId(id)), isNotNull(accounts.planType))),
    });
    const { tenantId } = await loadAs(await createPerson("Bruno"), old);
    expect(await findLoaded(tenantId)).toEqual({ amounts: [], plans: [] });
    const whole = await findLoaded((await loadAs(await createPerson("Eva"), text)).tenantId);
    expect(whole).toMatchObject({ amounts: [{}], plans: [{ planType: "roth_ira_us" }] });
  });

  it("version 3, from before retirement plans, loads without one", async () => {
    const text = await download(await fillHousehold(connection.db, await createPerson("Ana")));
    const old = alter(text, (file) => {
      file.version = 3;
      removeContributions(file);
      delete file.tables["retirementPlans"];
    });
    const { tenantId } = await loadAs(await createPerson("Bruno"), old);
    const plansOf = (id: string) =>
      connection.db
        .select()
        .from(retirementPlans)
        .where(eq(retirementPlans.tenantId, toTenantId(id)));
    expect(await plansOf(tenantId)).toEqual([]);
    expect(await plansOf((await loadAs(await createPerson("Eva"), text)).tenantId)).toHaveLength(1);
  });

  it("version 2, from before goals had a return, loads them without one", async () => {
    const text = await download(await fillHousehold(connection.db, await createPerson("Ana")));
    const old = alter(text, (file) => {
      file.version = 2;
      removeContributions(file);
      delete rowOf(file, "goals")["annualReturn"];
      delete file.tables["retirementPlans"];
    });
    const { tenantId } = await loadAs(await createPerson("Bruno"), old);
    const loaded = await connection.db.select().from(goals).where(eq(goals.tenantId, tenantId));
    expect(loaded.map(({ name, annualReturn }) => [name, annualReturn])).toEqual([["House", null]]);
  });

  it("version 1, from before goals, loads without them", async () => {
    const text = await download(await fillHousehold(connection.db, await createPerson("Ana")));
    const old = alter(text, (file) => {
      file.version = 1;
      removeContributions(file);
      file.tables = Object.fromEntries(
        Object.entries(file.tables).filter(
          ([name]) => !["goals", "goalAccounts", "retirementPlans"].includes(name),
        ),
      );
    });
    const loaded = await loadAs(await createPerson("Bruno"), old);
    const { tenantId } = loaded;
    expect(await connection.db.select().from(goals).where(eq(goals.tenantId, tenantId))).toEqual([]);
    expect(
      (await connection.db.select().from(accounts).where(eq(accounts.tenantId, tenantId))).length,
    ).toBeGreaterThan(0);
  });
});

describe("a file that isn't right writes nothing (ADR-0040 §4)", () => {
  let text: string;
  let victim: TenantContext;
  let person: TenantContext;
  beforeAll(async () => {
    victim = await fillHousehold(connection.db, await createPerson("Victim"));
    text = await download(await fillHousehold(connection.db, await createPerson("Ana")));
    person = await createPerson("Bruno");
  });

  const refuses = async (file: string, code = "copy_invalid") => {
    const before = await countHouseholds();
    expect(await load(person, file)).toMatchObject({ ok: false, error: { code } });
    expect(await countHouseholds()).toBe(before);
  };

  it("damaged, or changed without knowing how", async () => {
    await refuses("");
    await refuses("null");
    await refuses("{}");
    await refuses("[".repeat(200_000));
    await refuses(text.slice(0, -100));
    await refuses(text.replace("Everyday savings", "Everyday Savings"));
  });

  it("with goals that count more than all of an account, or an old version that has them", async () => {
    await refuses(
      alter(text, (file) => {
        // 60% of the account in one goal, and 60% in another.
        const goal = { ...rowOf(file, "goals"), id: uuidv7(), name: "Car" };
        file.tables["goals"]?.push(goal);
        file.tables["goalAccounts"]?.push({ ...rowOf(file, "goalAccounts"), id: uuidv7(), goalId: goal.id });
      }),
    );
    await refuses(alter(text, (file) => (file.version = 1)));
  });

  it("from a newer version", async () => {
    await refuses(
      alter(text, (file) => {
        file.version = COPY_VERSION + 1;
        file["somethingNew"] = [];
      }),
      "copy_too_new",
    );
  });

  it("that uses something this installation doesn't have, which it names", async () => {
    const file = alter(text, ({ shared }) => {
      const [institution] = shared.institutions;
      if (institution === undefined) throw new Error("none");
      institution["packKey"] = "unknown";
      institution["name"] = "Bank From Elsewhere";
    });
    expect(await load(person, file)).toEqual({
      ok: false,
      error: { code: "copy_needs_references", details: { missing: ["Bank From Elsewhere"] } },
    });
  });

  it("that points at another household by its ids", async () => {
    const { db } = connection;
    const [account] = await db.select().from(accounts).where(eq(accounts.tenantId, victim.tenantId));
    const [bank] = await db.select().from(institutions).where(eq(institutions.tenantId, victim.tenantId));
    if (account === undefined || bank === undefined) throw new Error("nothing to point at");
    await refuses(alter(text, (file) => (rowOf(file, "positions")["accountId"] = account.id)));
    await refuses(alter(text, (file) => (rowOf(file, "accounts")["institutionId"] = bank.id)));
    // Not even as something shared: it has no key in a pack.
    await refuses(
      alter(text, (file) => {
        rowOf(file, "accounts")["institutionId"] = bank.id;
        file.shared.institutions.push({ id: bank.id, jurisdictionCode: "py", packKey: "mine", name: "Mine" });
      }),
      "copy_needs_references",
    );
    // Using a row's id as its own gives it a new one, and leaves the victim's as it was.
    const reused = alter(text, (file) => {
      const own = rowOf(file, "householdSchemes");
      const old = String(own["id"]);
      for (const row of file.tables["householdSchemeAssignments"] ?? []) {
        if (row["householdSchemeId"] === old) row["householdSchemeId"] = account.id;
      }
      own["id"] = account.id;
    });
    const before = await download(victim);
    expect((await load(person, reused)).ok).toBe(true);
    expect(await download(victim)).toBe(before);
  });

  it("that tries to write what every household shares", async () => {
    const countShared = async () =>
      (
        await connection.db.select({ total: count() }).from(institutions).where(isNull(institutions.tenantId))
      )[0]?.total;
    const before = await countShared();
    await refuses(
      alter(text, (file) => Object.assign(rowOf(file, "institutions"), { origin: "pack", packKey: "fake" })),
    );
    await refuses(alter(text, (file) => (rowOf(file, "institutions")["tenantId"] = null)));
    await refuses(alter(text, (file) => (rowOf(file, "fxRates")["origin"] = "provider")));
    await refuses(alter(text, (file) => (file.tables["alerts"] = [])));
    await refuses(alter(text, (file) => (file.tables["tenants"] = [])));
    expect(await countShared()).toBe(before);
  });

  it.each([
    ["a value that isn't a number", "holdingsSnapshots", { principalAmount: "NaN" }],
    ["a number with an exponent", "holdingsSnapshots", { principalAmount: "1e9" }],
    ["a negative balance", "holdingsSnapshots", { principalAmount: "-1" }],
    ["a day that doesn't exist", "activities", { activityDate: "2026-02-30" }],
    ["a currency that doesn't exist", "instruments", { currency: "ZZZ" }],
    ["a kind Tego doesn't know", "accounts", { kind: "spaceship" }],
    ["a column that isn't there", "accounts", { isAdmin: true }],
    ["a character that can't be stored", "accounts", { name: "a\u0000b" }],
    ["coverage rules that can't be read", "householdSchemes", { rules: { cap: "all" } }],
    ["a template that can't be read", "importTemplates", { mapping: { columns: 1 } }],
  ])("with %s", async (_name, table, change) => {
    await refuses(alter(text, (file) => Object.assign(rowOf(file, table), change)));
  });

  it("with terms that can't be read, or a missing table", async () => {
    await refuses(
      alter(text, (file) => {
        const deposit = file.tables["instruments"]?.find((row) => row["valuationMode"] === "accrual");
        if (deposit === undefined) throw new Error("no deposit");
        deposit["terms"] = {};
      }),
    );
    await refuses(alter(text, (file) => delete file.tables["activities"]));
    await refuses(alter(text, (file) => file.tables["accounts"]?.push({ ...rowOf(file, "accounts") })));
  });

  it("never leaves half a household behind", async () => {
    const left = await connection.db.select().from(tenants).where(like(tenants.name, "Full%"));
    // The two filled ones, and the only copy these tests loaded.
    const owners = await Promise.all(
      left.map(({ id }) =>
        connection.db.select().from(tenantMembers).where(eq(tenantMembers.organizationId, id)),
      ),
    );
    expect(owners.every((rows) => rows.length === 1)).toBe(true);
  });
});
