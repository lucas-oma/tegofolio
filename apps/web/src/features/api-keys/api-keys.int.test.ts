// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import {
  accounts,
  activities,
  apiKeys,
  auditEvents,
  createDatabaseConnection,
  tenantMembers,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations } from "@tego/db/tooling";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveApiReader, resolveApiWriter } from "../../server/api/resolve-api-context";
import { confirmPassword } from "../../server/auth/confirm-password";
import {
  API_KEY_REQUESTS_PER_MINUTE,
  createAuth,
  PASSWORD_CONFIRMATION_RULE,
  type Auth,
} from "../../server/auth/create-auth";
import { resolveTenantContext, type TenantContext } from "../../server/tenant-context";
import { createActivityRepository } from "../activities/activity-repository";
import { createHouseholdRepository } from "../households/household-repository";
import { type ApiKeyAccess } from "./api-key-options";
import { createApiKeyRepository } from "./api-key-repository";
import { MAX_API_KEYS } from "./api-key-schemas";
import { createApiKey, deleteApiKey } from "./api-key-service";

const BASE_URL = "http://localhost:3000";
const PASSWORD = "correct horse battery staple";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let auth: Auth;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 4,
  });
  await runMigrations(connection.db);
  auth = createAuth({
    db: connection.db,
    secret: "test-secret-that-is-long-enough-0123456789",
    baseUrl: BASE_URL,
    cookieIntegration: "none",
  });
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

type Person = { readonly context: TenantContext; readonly headers: Headers };
let people = 0;

async function signUp(): Promise<Person> {
  people += 1;
  const { headers: answer } = await auth.api.signUpEmail({
    body: {
      name: `Person ${String(people)}`,
      email: `person${String(people)}@example.org`,
      password: PASSWORD,
    },
    returnHeaders: true,
  });
  const headers = new Headers({ cookie: answer.get("set-cookie")?.split(";")[0] ?? "" });
  const context = await resolveTenantContext({ auth, households: households(), headers });
  if (!context.ok) throw new Error(context.error.code);
  return { context: context.value, headers };
}

const households = () => createHouseholdRepository(connection.db);
const bearer = (key: string) => new Headers({ authorization: `Bearer ${key}` });
const resolve = (headers: Headers) => resolveApiReader({ auth, households: households(), headers });
const resolveWriter = (headers: Headers) => resolveApiWriter({ auth, households: households(), headers });

const create = ({ context, headers }: Person, password = PASSWORD, access: ApiKeyAccess = "read") =>
  createApiKey(
    context,
    { name: "Spreadsheet", lifetimeDays: 90, access, password },
    { auth, db: connection.db, headers },
  );

async function createKey(person: Person, access: ApiKeyAccess = "read"): Promise<string> {
  const created = await create(person, PASSWORD, access);
  if (!created.ok) throw new Error(created.error.code);
  return created.value.key;
}

const setKey = (person: Person, values: Partial<typeof apiKeys.$inferInsert>) =>
  connection.db.update(apiKeys).set(values).where(eq(apiKeys.referenceId, person.context.userId));

const otherTenant = (): TenantId => {
  const id = parseEntityId("tenant", "0190a000-0000-7000-8000-000000000001");
  if (!id.ok) throw new Error("id");
  return id.value;
};

describe("a key", () => {
  it("opens the household it was created in, as the person who created it", async () => {
    const ana = await signUp();
    const context = await resolve(bearer(await createKey(ana)));
    expect(context).toMatchObject({ ok: true, value: ana.context });
  });

  it("is never stored, only its hash and first characters", async () => {
    const ana = await signUp();
    const key = await createKey(ana);
    expect(key).toMatch(/^tego_[a-zA-Z]{64}$/);
    const [stored] = await connection.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.referenceId, ana.context.userId));
    const events = await connection.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, ana.context.userId));
    expect(JSON.stringify([stored, events])).not.toContain(key);
    expect(stored?.start).toBe(key.slice(0, 9));
    expect(events.map(({ action }) => action)).toContain("api_key_created");
  });

  it("never opens another household, even if the stored one is changed by hand", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    const key = await createKey(ana);
    await setKey(ana, { metadata: JSON.stringify({ tenantId: bruno.context.tenantId }) });
    expect(await resolve(bearer(key))).toEqual({ ok: false, error: { code: "forbidden" } });
  });

  it("stops working when its creator leaves the household", async () => {
    const ana = await signUp();
    const key = await createKey(ana);
    await connection.db
      .delete(tenantMembers)
      .where(
        and(
          eq(tenantMembers.organizationId, ana.context.tenantId),
          eq(tenantMembers.userId, ana.context.userId),
        ),
      );
    expect(await resolve(bearer(key))).toEqual({ ok: false, error: { code: "forbidden" } });
  });

  it("opens nothing without a household or without permission to read", async () => {
    const ana = await signUp();
    const key = await createKey(ana);
    await setKey(ana, { permissions: JSON.stringify({ household: [] }) });
    expect(await resolve(bearer(key))).toEqual({ ok: false, error: { code: "forbidden" } });
    // Like the keys the library could create before.
    await setKey(ana, { metadata: null, permissions: null });
    expect(await resolve(bearer(key))).toEqual({ ok: false, error: { code: "forbidden" } });
  });

  it("stops working when it expires", async () => {
    const ana = await signUp();
    const key = await createKey(ana);
    const [listed] = await createApiKeyRepository(connection.db).listApiKeys(
      ana.context.tenantId,
      ana.context.userId,
    );
    const days = ((listed?.expiresAt?.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(Math.round(days)).toBe(90);
    await setKey(ana, { expiresAt: new Date(Date.now() - 1000) });
    expect(await resolve(bearer(key))).toEqual({ ok: false, error: { code: "unauthenticated" } });
  });

  it("stops working when it's deleted, and only its owner can delete it", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    const key = await createKey(ana);
    const repository = createApiKeyRepository(connection.db);
    const [listed] = await repository.listApiKeys(ana.context.tenantId, ana.context.userId);
    const id = listed?.id ?? "";
    expect(await repository.listApiKeys(bruno.context.tenantId, bruno.context.userId)).toEqual([]);
    expect(await repository.listApiKeys(otherTenant(), ana.context.userId)).toEqual([]);
    expect((await deleteApiKey(bruno.context, id, repository)).ok).toBe(false);
    expect((await deleteApiKey({ ...ana.context, tenantId: otherTenant() }, id, repository)).ok).toBe(false);
    expect((await resolve(bearer(key))).ok).toBe(true);
    expect((await deleteApiKey(ana.context, id, repository)).ok).toBe(true);
    expect(await resolve(bearer(key))).toEqual({ ok: false, error: { code: "unauthenticated" } });
  });

  it("can only be used so many times a minute", async () => {
    const ana = await signUp();
    const key = await createKey(ana);
    await resolve(bearer(key));
    await setKey(ana, { requestCount: API_KEY_REQUESTS_PER_MINUTE - 1 });
    expect((await resolve(bearer(key))).ok).toBe(true);
    const refused = await resolve(bearer(key));
    if (refused.ok) throw new Error("not limited");
    expect(refused.error.code).toBe("rate_limited");
    const seconds = Number(refused.error.details?.["retryAfterSeconds"]);
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(60);
  });
});

describe("who is calling", () => {
  it("accepts a browser session", async () => {
    const ana = await signUp();
    expect(await resolve(ana.headers)).toEqual({ ok: true, value: ana.context });
  });

  it("never falls back to the session when the key is wrong", async () => {
    const ana = await signUp();
    const cookie = ana.headers.get("cookie") ?? "";
    for (const authorization of [`Bearer tego_${"x".repeat(64)}`, "Bearer ", "Basic YTpi", ""]) {
      const context = await resolve(new Headers({ cookie, authorization }));
      expect(context).toEqual({ ok: false, error: { code: "unauthenticated" } });
    }
  });

  it("doesn't accept a key anywhere else", async () => {
    const ana = await signUp();
    const key = await createKey(ana);
    expect((await resolve(new Headers({ "x-api-key": key }))).ok).toBe(false);
    // The screens, their actions and the downloads use the session only.
    for (const headers of [bearer(key), new Headers({ "x-api-key": key })]) {
      expect(await resolveTenantContext({ auth, households: households(), headers })).toEqual({
        ok: false,
        error: { code: "unauthenticated" },
      });
    }
  });
});

describe("who can write", () => {
  it("is only a key allowed to, for its own household", async () => {
    const ana = await signUp();
    const [readOnly, writer] = [await createKey(ana), await createKey(ana, "read_write")];
    expect(await resolveWriter(bearer(readOnly))).toEqual({
      ok: false,
      error: { code: "api_key_read_only" },
    });
    const context = await resolveWriter(bearer(writer));
    if (!context.ok) throw new Error(context.error.code);
    expect(context.value).toMatchObject(ana.context);
    const listed = await createApiKeyRepository(connection.db).listApiKeys(
      ana.context.tenantId,
      ana.context.userId,
    );
    expect(listed.find(({ id }) => id === context.value.apiKeyId)?.access).toBe("read_write");
    expect(listed.map(({ access }) => access).sort()).toEqual(["read", "read_write"]);
  });

  it("is never a browser session", async () => {
    const ana = await signUp();
    expect((await resolve(ana.headers)).ok).toBe(true);
    expect(await resolveWriter(ana.headers)).toEqual({ ok: false, error: { code: "unauthenticated" } });
  });

  it("is never someone whose key was moved to another household or who left theirs", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    const key = await createKey(ana, "read_write");
    await setKey(ana, { metadata: JSON.stringify({ tenantId: bruno.context.tenantId }) });
    expect(await resolveWriter(bearer(key))).toEqual({ ok: false, error: { code: "forbidden" } });
  });
});

describe("creating a key", () => {
  it("asks for the right password", async () => {
    const ana = await signUp();
    expect(await create(ana, "not the password")).toEqual({ ok: false, error: { code: "wrong_password" } });
    expect((await create(ana)).ok).toBe(true);
  });

  it("stops after too many wrong passwords, even with the right one, without affecting others", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    const attempt = (person: Person, password: string) =>
      confirmPassword(
        { userId: person.context.userId, password, headers: person.headers },
        { auth, db: connection.db },
      );
    const wrong = await Promise.all(
      Array.from({ length: PASSWORD_CONFIRMATION_RULE.max + 3 }, () => attempt(ana, "wrong")),
    );
    const codes = wrong.map((result) => (result.ok ? "ok" : result.error.code));
    expect(codes.filter((code) => code === "wrong_password")).toHaveLength(PASSWORD_CONFIRMATION_RULE.max);
    expect(await attempt(ana, PASSWORD)).toEqual({ ok: false, error: { code: "rate_limited" } });
    expect((await attempt(bruno, PASSWORD)).ok).toBe(true);
  });

  it("allows a limited number per household", async () => {
    const ana = await signUp();
    for (let count = 0; count < MAX_API_KEYS; count += 1) expect((await create(ana)).ok).toBe(true);
    expect(await create(ana)).toEqual({ ok: false, error: { code: "too_many_api_keys" } });
  });

  it("isn't possible at the sign-in library's own addresses", async () => {
    const ana = await signUp();
    const key = await createKey(ana);
    const [listed] = await createApiKeyRepository(connection.db).listApiKeys(
      ana.context.tenantId,
      ana.context.userId,
    );
    const requests = [
      ["POST", "/api-key/create", { name: "x" }],
      ["POST", "/api-key/create/", { name: "x" }],
      ["POST", "/api-key/update", { keyId: listed?.id, name: "x" }],
      ["POST", "/api-key/delete", { keyId: listed?.id }],
      ["POST", "/api-key/verify", { key }],
      ["GET", "/api-key/list", undefined],
      ["GET", `/api-key/get?id=${listed?.id ?? ""}`, undefined],
      ["POST", "/verify-password", { password: PASSWORD }],
    ] as const;
    for (const [method, path, body] of requests) {
      const response = await auth.handler(
        new Request(`${BASE_URL}/api/auth${path}`, {
          method,
          headers: {
            cookie: ana.headers.get("cookie") ?? "",
            origin: BASE_URL,
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      expect([path, response.status]).toEqual([path, 404]);
    }
    expect((await resolve(bearer(key))).ok).toBe(true);
  });
});

describe("the ledger in pages", () => {
  it("returns every entry once, newest first, and never another household's", async () => {
    const ana = await signUp();
    const bruno = await signUp();
    const { db } = connection;
    const addEntries = async ({ context: { tenantId } }: Person, count: number) => {
      const [account] = await db
        .insert(accounts)
        .values({ tenantId, name: "Cash", kind: "cash", trackingMode: "holdings" })
        .returning({ id: accounts.id });
      if (account === undefined) throw new Error("account");
      // One statement, so they all share the moment they were recorded; three share each date.
      await db.insert(activities).values(
        Array.from({ length: count }, (_, index) => ({
          tenantId,
          accountId: account.id,
          type: "deposit",
          activityDate: `2026-01-${String(1 + Math.floor(index / 3)).padStart(2, "0")}`,
          amount: "10.50",
          currency: "USD",
        })),
      );
    };
    await addEntries(ana, 8);
    await addEntries(bruno, 2);
    const repository = createActivityRepository(db);
    const seen: { readonly id: string; readonly date: string }[] = [];
    let cursor: string | undefined;
    do {
      const page = await repository.listActivities(ana.context.tenantId, {
        limit: 3,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (page === undefined) throw new Error("page");
      seen.push(...page.data);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen).toHaveLength(8);
    expect(new Set(seen.map(({ id }) => id)).size).toBe(8);
    const dates = seen.map(({ date }) => date);
    expect(dates).toEqual([...dates].sort().reverse());

    const others = await repository.listActivities(bruno.context.tenantId, { limit: 1 });
    const foreign = others?.data[0]?.id ?? "";
    expect(
      await repository.listActivities(ana.context.tenantId, { limit: 3, cursor: foreign }),
    ).toBeUndefined();
    expect(await repository.listActivities(ana.context.tenantId, { limit: 3, cursor: "x" })).toBeUndefined();
  });
});
