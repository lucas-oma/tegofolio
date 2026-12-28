// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate, type TenantId } from "@tego/core";
import {
  accounts,
  activities,
  alerts,
  alertSettings,
  apiKeys,
  auditEvents,
  authSessions,
  createDatabaseConnection,
  depositorExclusions,
  fxRates,
  householdMembers,
  householdSchemeAssignments,
  householdSchemes,
  importTemplates,
  institutions,
  institutionStatusEvents,
  instruments,
  positions,
  prices,
  resolutionEvents,
  resolutionExchangeRates,
  resolutionPayoutStages,
  tenantMembers,
  tenants,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveApiReader } from "../../server/api/resolve-api-context";
import { createAuth, type Auth } from "../../server/auth/create-auth";
import { resolveTenantContext, type TenantContext } from "../../server/tenant-context";
import { createApiKey } from "../api-keys/api-key-service";
import { createExampleRepository } from "../example-household/example-repository";
import { openExample } from "../example-household/example-service";
import { createHouseholdRepository } from "./household-repository";
import { deleteHousehold, findHouseholdToName, openHousehold } from "./household-service";

const PASSWORD = "correct horse battery staple";
const SHARED_TABLES = new Set(["audit_events"]);

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let auth: Auth;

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
  auth = createAuth({
    db: connection.db,
    secret: "test-secret-that-is-long-enough-0123456789",
    baseUrl: "http://localhost:3000",
    cookieIntegration: "none",
  });
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

type Person = { readonly email: string; readonly context: TenantContext; readonly headers: Headers };
let people = 0;

const households = () => createHouseholdRepository(connection.db);
const resolve = (headers: Headers) => resolveTenantContext({ auth, households: households(), headers });
const sessionHeaders = (answer: Headers) =>
  new Headers({ cookie: answer.get("set-cookie")?.split(";")[0] ?? "" });

async function openedBy(headers: Headers): Promise<TenantId | undefined> {
  const context = await resolve(headers);
  return context.ok ? context.value.tenantId : undefined;
}

async function signUp(): Promise<Person> {
  people += 1;
  const email = `person${String(people)}@example.org`;
  const { headers: answer } = await auth.api.signUpEmail({
    body: { name: `Person ${String(people)}`, email, password: PASSWORD },
    returnHeaders: true,
  });
  const headers = sessionHeaders(answer);
  const context = await resolve(headers);
  if (!context.ok) throw new Error(context.error.code);
  return { email, context: context.value, headers };
}

async function signIn({ email }: Person): Promise<Headers> {
  const { headers } = await auth.api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  return sessionHeaders(headers);
}

function toTenantId(value: string): TenantId {
  const id = parseEntityId("tenant", value);
  if (!id.ok) throw new Error("id");
  return id.value;
}

async function addHousehold(person: Person, name: string, role = "owner"): Promise<TenantId> {
  const id = toTenantId(uuidv7());
  await connection.db.insert(tenants).values({ id, name, slug: id, createdAt: new Date() });
  await connection.db.insert(tenantMembers).values({
    id: uuidv7(),
    organizationId: id,
    userId: person.context.userId,
    role,
    createdAt: new Date(),
  });
  return id;
}

const openIn = ({ context, headers }: Person, tenantId: TenantId, session = headers) =>
  openHousehold(context, tenantId, { auth, households: households(), headers: session });

const remove = (
  { context, headers }: Person,
  tenantId: TenantId,
  name: string,
  password: string = PASSWORD,
) => deleteHousehold(context, { tenantId, name, password }, { auth, db: connection.db, headers });

const exists = async (tenantId: TenantId) =>
  (await connection.db.select().from(tenants).where(eq(tenants.id, tenantId))).length === 1;

describe("opening a household (ADR-0040 §5)", () => {
  it("lists a person's own, and nobody else's", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    const second = await addHousehold(ana, "Second");
    await addHousehold(bruno, "Bruno's second");
    const listed = await households().listHouseholds(ana.context.userId);
    expect(listed.map(({ tenantId }) => tenantId)).toEqual([ana.context.tenantId, second]);
    expect(listed.every(({ isExample, role }) => !isExample && role === "owner")).toBe(true);
  });

  it("signs in to the oldest one until another is opened, then to the last one opened", async () => {
    const ana = await signUp();
    const second = await addHousehold(ana, "Second");
    expect(await openedBy(await signIn(ana))).toBe(ana.context.tenantId);
    expect((await openIn(ana, second)).ok).toBe(true);
    expect(await openedBy(ana.headers)).toBe(second);
    expect(await openedBy(await signIn(ana))).toBe(second);
    expect((await openIn(ana, ana.context.tenantId)).ok).toBe(true);
    expect(await openedBy(await signIn(ana))).toBe(ana.context.tenantId);
  });

  it("never changes what another device has open", async () => {
    const ana = await signUp();
    const second = await addHousehold(ana, "Second");
    // The session from sign-up doesn't name a household yet.
    const [session] = await connection.db
      .select()
      .from(authSessions)
      .where(eq(authSessions.userId, ana.context.userId));
    expect(session?.activeOrganizationId).toBeNull();
    const phone = await signIn(ana);
    expect((await openIn(ana, second, phone)).ok).toBe(true);
    expect(await openedBy(phone)).toBe(second);
    expect(await openedBy(ana.headers)).toBe(ana.context.tenantId);
  });

  it("is named on every screen only for people with more than one", async () => {
    const ana = await signUp();
    const example = await createExampleRepository(connection.db).createExample(ana.context.userId, {
      name: "Example",
      ownerName: "Ana",
    });
    if (example === undefined) throw new Error("example");
    expect(await findHouseholdToName(ana.context, households())).toBeUndefined();
    const second = await addHousehold(ana, "Second");
    expect((await findHouseholdToName({ ...ana.context, tenantId: second }, households()))?.name).toBe(
      "Second",
    );
    expect(await findHouseholdToName({ ...ana.context, tenantId: example }, households())).toBeUndefined();
  });

  it("refuses someone else's, and stays where it was", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    expect(await openIn(ana, bruno.context.tenantId)).toEqual({ ok: false, error: { code: "not_found" } });
    expect(await openedBy(ana.headers)).toBe(ana.context.tenantId);
  });

  it("never signs in to the example", async () => {
    const ana = await signUp();
    const example = await createExampleRepository(connection.db).createExample(ana.context.userId, {
      name: "Example",
      ownerName: "Ana",
    });
    if (example === undefined) throw new Error("example");
    expect((await openIn(ana, example)).ok).toBe(true);
    expect(await openedBy(ana.headers)).toBe(example);
    expect(await openedBy(await signIn(ana))).toBe(ana.context.tenantId);
  });

  it("can't create one through the sign-in library's own address", async () => {
    const ana = await signUp();
    const headers = new Headers(ana.headers);
    headers.set("content-type", "application/json");
    headers.set("origin", "http://localhost:3000");
    const answer = await auth.handler(
      new Request("http://localhost:3000/api/auth/organization/create", {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Another", slug: "another" }),
      }),
    );
    expect(answer.status).toBe(404);
    expect(await households().listHouseholds(ana.context.userId)).toHaveLength(1);
  });
});

/** Every table that holds a household's rows, and how many it has. */
async function countRows(tenantId: TenantId): Promise<Map<string, number>> {
  const { db } = connection;
  const tables = await db.execute<{ table_name: string }>(
    sql`select table_name from information_schema.columns where table_schema = 'public' and column_name = 'tenant_id' order by table_name`,
  );
  const counts = new Map<string, number>();
  for (const { table_name: table } of tables.rows) {
    if (SHARED_TABLES.has(table)) continue;
    const { rows } = await db.execute<{ count: number }>(
      sql`select count(*)::int as count from ${sql.identifier(table)} where tenant_id = ${tenantId}`,
    );
    counts.set(table, rows[0]?.count ?? -1);
  }
  return counts;
}

/** A real household with something in every table: the example's data, and what the example doesn't have. */
async function fillHousehold(person: Person): Promise<TenantId> {
  const { db } = connection;
  const asOf = parseIsoDate("2026-12-26");
  if (!asOf.ok) throw new Error("date");
  const opened = await openExample(
    person.context,
    {
      jurisdictionCode: "py",
      language: "en",
      asOf: asOf.value,
      getLabels: (institution) => ({
        accountName: `Claims: ${institution}`,
        insuredClaim: "Insured",
        uncoveredClaim: "Uncovered",
      }),
    },
    db,
  );
  if (!opened.ok) throw new Error(opened.error.code);
  const { tenantId } = opened.value;
  await db.update(tenants).set({ isExample: false, name: "Full" }).where(eq(tenants.id, tenantId));

  const first = <Row>(rows: readonly Row[]): Row => {
    const [row] = rows;
    if (row === undefined) throw new Error("nothing to fill with");
    return row;
  };
  const date = "2026-12-01";
  const member = first(
    await db.select().from(householdMembers).where(eq(householdMembers.tenantId, tenantId)),
  );
  const account = first(
    await db
      .select()
      .from(accounts)
      .where(and(eq(accounts.tenantId, tenantId), isNotNull(accounts.institutionId))),
  );
  const instrument = first(await db.select().from(instruments).where(eq(instruments.tenantId, tenantId)));
  const position = first(await db.select().from(positions).where(eq(positions.tenantId, tenantId)));
  const institution = first(
    await db
      .insert(institutions)
      .values({ origin: "user", tenantId, jurisdictionCode: "py", name: "Mine", type: "bank" })
      .returning(),
  );
  // An account and a failure at an institution of its own, taken over by another of its own.
  await db.insert(accounts).values({ ...account, id: uuidv7(), name: "Own", institutionId: institution.id });
  const status = first(
    await db
      .insert(institutionStatusEvents)
      .values({ tenantId, institutionId: institution.id, status: "in_resolution", effectiveDate: date })
      .returning(),
  );
  const failure = first(
    await db
      .insert(resolutionEvents)
      .values({ tenantId, statusEventId: status.id, acquirerInstitutionId: institution.id })
      .returning(),
  );
  const currencies = { base: "USD", quote: "PYG", rate: "7000" };
  await db.insert(resolutionExchangeRates).values({ tenantId, resolutionEventId: failure.id, ...currencies });
  await db.insert(resolutionPayoutStages).values({
    tenantId,
    resolutionEventId: failure.id,
    payableOn: date,
    cumulativeCeiling: "1000",
    currency: "PYG",
  });
  const scheme = first(
    await db
      .insert(householdSchemes)
      .values({
        tenantId,
        name: "Policy",
        guarantorInstitutionId: institution.id,
        currency: "PYG",
        effectiveFrom: date,
        rules: {},
        rulesHash: "hash",
      })
      .returning(),
  );
  await db.insert(householdSchemeAssignments).values([
    { tenantId, householdSchemeId: scheme.id, institutionId: institution.id },
    { tenantId, householdSchemeId: scheme.id, accountId: account.id },
  ]);
  await db.insert(depositorExclusions).values({
    tenantId,
    householdMemberId: member.id,
    institutionId: institution.id,
    exclusion: "related_parties",
  });
  await db
    .insert(fxRates)
    .values({ origin: "manual", source: "manual", tenantId, rateDate: date, ...currencies })
    .onConflictDoNothing();
  await db
    .insert(prices)
    .values({
      origin: "manual",
      source: "manual",
      tenantId,
      instrumentId: instrument.id,
      priceDate: date,
      price: "1",
      currency: "PYG",
    })
    .onConflictDoNothing();
  await db.insert(alerts).values({
    tenantId,
    rule: "institution_concentration",
    dedupeKey: "test",
    institutionId: institution.id,
    householdMemberId: member.id,
    positionId: position.id,
    openedOn: date,
  });
  await db.insert(alertSettings).values({ tenantId }).onConflictDoNothing();
  await db.insert(importTemplates).values({ tenantId, name: "Bank", kind: "deposits", mapping: {} });
  return tenantId;
}

describe("deleting a household (ADR-0040 §5)", () => {
  it("removes everything in it, its keys included, and touches no other household", async () => {
    const { db } = connection;
    const ana = await signUp();
    const bruno = await signUp();
    const [tenantId, untouched] = [await fillHousehold(ana), await fillHousehold(bruno)];
    const before = await countRows(tenantId);
    // A new table has to be added to `fillHousehold`, or this wouldn't prove it's emptied.
    expect([...before].filter(([, count]) => count === 0)).toEqual([]);
    const countShared = async () =>
      (await db.execute(sql`select count(*) from institutions where tenant_id is null`)).rows;
    const [others, shared] = [await countRows(untouched), await countShared()];

    const key = async (context: TenantContext) => {
      const created = await createApiKey(
        context,
        { name: "Program", lifetimeDays: 30, access: "read", password: PASSWORD },
        { auth, db, headers: ana.headers },
      );
      if (!created.ok) throw new Error(created.error.code);
      return new Headers({ authorization: `Bearer ${created.value.key}` });
    };
    const [deletedKey, keptKey] = [await key({ ...ana.context, tenantId }), await key(ana.context)];
    expect((await openIn(ana, tenantId)).ok).toBe(true);

    expect(await remove(ana, tenantId, "Full")).toEqual({ ok: true, value: undefined });
    expect(await exists(tenantId)).toBe(false);
    expect([...(await countRows(tenantId))].filter(([, count]) => count !== 0)).toEqual([]);
    expect(await countRows(untouched)).toEqual(others);
    expect(await countShared()).toEqual(shared);

    // The session goes back to a household that exists; only the other key still works.
    expect(await openedBy(ana.headers)).toBe(ana.context.tenantId);
    const read = (headers: Headers) => resolveApiReader({ auth, households: households(), headers });
    expect(await read(deletedKey)).toEqual({ ok: false, error: { code: "unauthenticated" } });
    expect((await read(keptKey)).ok).toBe(true);
    const keys = await db.select().from(apiKeys).where(eq(apiKeys.referenceId, ana.context.userId));
    expect(keys).toHaveLength(1);

    // What's left says who and when, never the name.
    const [event] = await db.select().from(auditEvents).where(eq(auditEvents.action, "household_deleted"));
    expect(event).toMatchObject({ tenantId, userId: ana.context.userId, metadata: {} });
    // The ledger still refuses any other deletion.
    await expect(db.delete(activities).where(eq(activities.tenantId, untouched))).rejects.toThrow();
  });

  it("needs its exact name and the person's password", async () => {
    const ana = await signUp();
    const second = await addHousehold(ana, "Casa  Ñandutí");
    expect(await remove(ana, second, "casa ñandutí")).toEqual({
      ok: false,
      error: { code: "household_name_mismatch" },
    });
    expect(await remove(ana, second, "Casa Ñandutí", "not the password")).toEqual({
      ok: false,
      error: { code: "wrong_password" },
    });
    expect(await exists(second)).toBe(true);
    // As the page shows it: spaces around it or repeated, and how accents are encoded, don't count.
    expect((await remove(ana, second, " Casa Ñandutí ".normalize("NFD"))).ok).toBe(true);
    expect(await exists(second)).toBe(false);
  });

  it("is only for its owner", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    const shared = await addHousehold(ana, "Shared");
    await connection.db.insert(tenantMembers).values({
      id: uuidv7(),
      organizationId: shared,
      userId: bruno.context.userId,
      role: "admin",
      createdAt: new Date(),
    });
    expect(await remove(bruno, shared, "Shared")).toEqual({ ok: false, error: { code: "forbidden" } });
    expect(await remove(bruno, ana.context.tenantId, ana.context.userName)).toEqual({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await exists(shared)).toBe(true);
  });

  it("never deletes the last one, not even two at the same moment, and the example doesn't count", async () => {
    const ana = await signUp();
    const example = await createExampleRepository(connection.db).createExample(ana.context.userId, {
      name: "Example",
      ownerName: "Ana",
    });
    if (example === undefined) throw new Error("example");
    const own = { id: ana.context.tenantId, name: ana.context.userName };
    const lastOne = { ok: false, error: { code: "last_household" } };
    expect(await remove(ana, own.id, own.name)).toEqual(lastOne);
    // The example has its own way out.
    expect(await remove(ana, example, "Example")).toEqual({ ok: false, error: { code: "not_found" } });

    const second = await addHousehold(ana, "Second");
    const results = await Promise.all([remove(ana, own.id, own.name), remove(ana, second, "Second")]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results).toContainEqual(lastOne);
    expect((await exists(own.id)) !== (await exists(second))).toBe(true);
    expect((await resolve(ana.headers)).ok).toBe(true);
  });
});
