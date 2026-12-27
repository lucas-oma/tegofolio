// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  activities,
  auditEvents,
  holdingsSnapshots,
  instruments,
  positions,
  prices,
  createDatabaseConnection,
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

import { type ApiWriterContext } from "../../server/api/resolve-api-context";
import { runInTransaction } from "../../server/api/run-in-transaction";
import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createInvestmentRepository } from "../investments/investment-repository";
import { addInvestmentInputSchema, type AddInvestmentInput } from "../investments/investment-schemas";
import { addInvestment, getInvestment, undoInvestmentEntry } from "../investments/investment-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { postActivity, putBalance, putPrice } from "./api-write-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

const toDate = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const asOf = toDate("2026-12-26");

const dependencies = () => ({
  investments: createInvestmentRepository(connection.db),
  accounts: createAccountRepository(connection.db),
  balances: createBalanceRepository(connection.db),
  resolutions: createResolutionRepository(connection.db),
  asOf,
});

async function createHousehold(name: string): Promise<TenantContext> {
  const userId = uuidv7();
  const tenantId = parseEntityId("tenant", uuidv7());
  if (!tenantId.ok) throw new Error("id");
  await connection.db.insert(users).values({ id: userId, name, email: `${userId}@example.org` });
  await connection.db
    .insert(tenants)
    .values({ id: tenantId.value, name, slug: userId, createdAt: new Date() });
  return { userId, userName: name, tenantId: tenantId.value, role: "owner" };
}

async function addAccount(context: TenantContext): Promise<string> {
  const account = await createAccount(
    context,
    { name: "Broker", kind: "brokerage" },
    {
      accounts: createAccountRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
    },
  );
  if (!account.ok) throw new Error(account.error.code);
  return account.value.accountId;
}

type Changes = Partial<Record<keyof AddInvestmentInput, string | undefined>>;

async function add(context: TenantContext, changes: Changes = {}): Promise<string> {
  const input = addInvestmentInputSchema.parse({
    accountId: changes.accountId ?? (await addAccount(context)),
    instrumentType: "stock",
    name: "Example shares",
    symbol: "EXMP",
    currency: "USD",
    date: "2025-12-26",
    quantity: "10",
    cost: "1000",
    price: "110",
    ...changes,
  });
  const added = await addInvestment(context, input, dependencies());
  if (!added.ok) throw new Error(added.error.code);
  return added.value.positionId;
}

/** Cash with a balance from 1 January 2026. */
async function addCash(context: TenantContext, amount: string, currency = "USD"): Promise<string> {
  const { accounts, balances } = dependencies();
  const input = addBalanceInputSchema.parse({
    accountId: await addAccount(context),
    instrumentType: "cash",
    name: "Cash",
    currency,
    asOfDate: "2026-01-01",
    principalAmount: amount,
  });
  const institutionRepository = createInstitutionRepository(connection.db);
  const added = await addBalance(context, input, { accounts, balances, institutions: institutionRepository });
  if (!added.ok) throw new Error(added.error.code);
  return added.value.positionId;
}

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

const API_KEY_ID = "key-1";
const toWriter = (context: TenantContext): ApiWriterContext => ({ ...context, apiKeyId: API_KEY_ID });

const usd = (amount: string) => ({ amount, currency: "USD" });

const post = (context: TenantContext, positionId: string, body: unknown, idempotencyKey: string | null) =>
  runInTransaction(connection.db, (db) =>
    postActivity(toWriter(context), { positionId, idempotencyKey, body }, { db, asOf }),
  );
const balance = (context: TenantContext, positionId: string, body: unknown, date = "2026-12-01") =>
  runInTransaction(connection.db, (db) =>
    putBalance(toWriter(context), { positionId, date, body }, { db, asOf }),
  );
const price = (context: TenantContext, positionId: string, body: unknown, date = "2026-12-01") =>
  runInTransaction(connection.db, (db) =>
    putPrice(toWriter(context), { positionId, date, body }, { db, asOf }),
  );

const codeOf = (result: { ok: true } | { ok: false; error: { code: string } }) =>
  result.ok ? "ok" : result.error.code;

async function unitsOf(context: TenantContext, positionId: string): Promise<string> {
  const investment = await getInvestment(context, positionId, dependencies());
  if (!investment.ok) throw new Error(investment.error.code);
  return investment.value.returns.holding.quantity.toFixed();
}

async function amountOf(context: TenantContext, positionId: string): Promise<string | undefined> {
  const listed = await createBalanceRepository(connection.db).listPositionsWithLatestBalance(
    context.tenantId,
  );
  return listed
    .find((entry) => entry.positionId === positionId)
    ?.latest?.principalAmount.replace(/\.?0+$/, "");
}

const listEntries = (context: TenantContext) =>
  connection.db.select().from(activities).where(eq(activities.tenantId, context.tenantId));
const listAudit = (context: TenantContext) =>
  connection.db.select().from(auditEvents).where(eq(auditEvents.tenantId, context.tenantId));

const BUY = { type: "buy", date: "2026-06-01", quantity: "5", amount: usd("500"), fee: usd("2.50") };

describe("recording an entry through the API", () => {
  it("records it once however many times it's sent, and leaves an audit line without amounts", async () => {
    const ana = await createHousehold("Ana");
    const shares = await add(ana);
    const first = await post(ana, shares, BUY, "order-1");
    if (!first.ok) throw new Error(first.error.code);
    expect(first.value.isRepeated).toBe(false);
    expect(await post(ana, shares, BUY, "order-1")).toEqual({
      ok: true,
      value: { id: first.value.id, isRepeated: true },
    });
    // The same amounts written another way are the same entry.
    const rewritten = { ...BUY, quantity: "5.0", amount: usd("500.00") };
    expect(await post(ana, shares, rewritten, "order-1")).toMatchObject({ value: { isRepeated: true } });
    expect(await unitsOf(ana, shares)).toBe("15");

    const [line, ...others] = await listAudit(ana);
    expect(others).toEqual([]);
    expect(line).toMatchObject({
      userId: ana.userId,
      action: "api_activity_recorded",
      entityId: first.value.id,
      metadata: { apiKeyId: API_KEY_ID },
    });
    expect(JSON.stringify(line)).not.toContain("500");
  });

  it("records one entry when the same request arrives several times at once", async () => {
    const ana = await createHousehold("Ana");
    const shares = await add(ana);
    const results = await Promise.all([1, 2, 3, 4].map(() => post(ana, shares, BUY, "order-1")));
    expect(results.map(codeOf)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(results.filter((result) => result.ok && !result.value.isRepeated)).toHaveLength(1);
    expect(new Set(results.map((result) => (result.ok ? result.value.id : ""))).size).toBe(1);
    expect(await listEntries(ana)).toHaveLength(1);
  });

  it("refuses a key used for something different, on any investment", async () => {
    const ana = await createHousehold("Ana");
    const shares = await add(ana);
    const others = await add(ana, { name: "Other shares" });
    const cash = await addCash(ana, "10000");
    expect(codeOf(await post(ana, shares, BUY, "order-1"))).toBe("ok");
    for (const change of [
      { quantity: "6" },
      { amount: usd("501") },
      { fee: undefined },
      { date: "2026-06-02" },
      { type: "sell" },
      { moneyPositionId: cash },
    ]) {
      expect(codeOf(await post(ana, shares, { ...BUY, ...change }, "order-1"))).toBe(
        "idempotency_key_reused",
      );
    }
    expect(codeOf(await post(ana, others, BUY, "order-1"))).toBe("idempotency_key_reused");
    const atOnce = await Promise.all([post(ana, shares, BUY, "order-2"), post(ana, others, BUY, "order-2")]);
    expect(atOnce.map(codeOf).sort()).toEqual(["idempotency_key_reused", "ok"]);
    expect(await listEntries(ana)).toHaveLength(2);
  });

  it("answers a repeated sale even though its units are gone, and one that was undone", async () => {
    const ana = await createHousehold("Ana");
    const shares = await add(ana);
    const sale = { type: "sell", date: "2026-06-01", quantity: "10", amount: usd("1200") };
    const first = await post(ana, shares, sale, "sale-1");
    if (!first.ok) throw new Error(first.error.code);
    expect(await post(ana, shares, sale, "sale-1")).toMatchObject({ value: { isRepeated: true } });
    expect(codeOf(await post(ana, shares, sale, "sale-2"))).toBe("units_not_held");
    await undoInvestmentEntry(ana, { positionId: shares, activityId: first.value.id }, dependencies());
    // Undone on purpose by the person: the program sending it again doesn't bring it back.
    expect(await post(ana, shares, sale, "sale-1")).toMatchObject({ value: { isRepeated: true } });
    expect(await unitsOf(ana, shares)).toBe("10");
  });

  it("moves the money once", async () => {
    const ana = await createHousehold("Ana");
    const shares = await add(ana);
    const cash = await addCash(ana, "1000");
    const purchase = { ...BUY, moneyPositionId: cash };
    expect(codeOf(await post(ana, shares, purchase, "order-1"))).toBe("ok");
    expect(await post(ana, shares, purchase, "order-1")).toMatchObject({ value: { isRepeated: true } });
    expect(await amountOf(ana, cash)).toBe("497.5");
    expect(codeOf(await post(ana, shares, purchase, "order-2"))).toBe("not_enough_money");
    expect(await amountOf(ana, cash)).toBe("497.5");
    expect(await listAudit(ana)).toHaveLength(1);
  });

  it("records splits, dividends and fees", async () => {
    const ana = await createHousehold("Ana");
    const shares = await add(ana);
    const entries = [
      { type: "split", date: "2026-05-01", ratio: "2" },
      { type: "dividend", date: "2026-05-02", amount: usd("12.34") },
      { type: "fee", date: "2026-05-03", amount: usd("1") },
    ];
    for (const [index, entry] of entries.entries()) {
      expect(codeOf(await post(ana, shares, entry, `entry-${String(index)}`))).toBe("ok");
      expect(await post(ana, shares, entry, `entry-${String(index)}`)).toMatchObject({
        value: { isRepeated: true },
      });
    }
    expect(await unitsOf(ana, shares)).toBe("20");
    expect(await listEntries(ana)).toHaveLength(3);
  });

  it("passes the same checks as the app, and says what's wrong", async () => {
    const ana = await createHousehold("Ana");
    const shares = await add(ana);
    const attempts = [
      [{ ...BUY, date: "2026-12-27" }, "date_in_future"],
      [{ ...BUY, date: "2025-01-01" }, "entry_before_start"],
      [{ ...BUY, amount: { amount: "500", currency: "PYG" } }, "currency_mismatch"],
      [{ ...BUY, fee: { amount: "2", currency: "PYG" } }, "currency_mismatch"],
      [{ ...BUY, moneyPositionId: uuidv7() }, "position_not_found"],
      [{ ...BUY, quantity: "0" }, "invalid_request"],
      [{ ...BUY, quantity: 5 }, "invalid_request"],
      [{ ...BUY, quantity: "-5" }, "invalid_request"],
      [{ ...BUY, amount: usd("1e3") }, "invalid_request"],
      [{ ...BUY, date: "2026-02-30" }, "invalid_request"],
      [{ ...BUY, type: "gift" }, "invalid_request"],
      [null, "invalid_request"],
    ] as const;
    for (const [body, code] of attempts) {
      expect([body, codeOf(await post(ana, shares, body, "order-1"))]).toEqual([body, code]);
    }
    const typo = await post(ana, shares, { ...BUY, commission: "3" }, "order-1");
    expect(typo).toMatchObject({ error: { details: { issues: ["commission"] } } });
    for (const key of [null, "", "with space", "x".repeat(201)]) {
      expect(await post(ana, shares, BUY, key)).toMatchObject({
        error: { code: "invalid_request", details: { issues: ["Idempotency-Key"] } },
      });
    }
    expect(await listEntries(ana)).toEqual([]);
    expect(await listAudit(ana)).toEqual([]);
  });
});

describe("recording a balance or a price through the API", () => {
  it("replaces the one of the same day", async () => {
    const ana = await createHousehold("Ana");
    const cash = await addCash(ana, "1000");
    const shares = await add(ana);
    for (const amount of ["2000", "3000"]) {
      expect(codeOf(await balance(ana, cash, { principal: usd(amount) }))).toBe("ok");
      expect(codeOf(await price(ana, shares, { price: usd(amount) }))).toBe("ok");
    }
    expect(await amountOf(ana, cash)).toBe("3000");
    const snapshots = await connection.db
      .select()
      .from(holdingsSnapshots)
      .where(eq(holdingsSnapshots.positionId, cash));
    expect(snapshots).toHaveLength(2);
    const typed = await connection.db.select().from(prices).where(eq(prices.tenantId, ana.tenantId));
    expect(typed.filter(({ priceDate }) => priceDate === "2026-12-01")).toHaveLength(1);
    const actions = (await listAudit(ana)).map(({ action }) => action);
    expect(actions.filter((action) => action === "api_balance_recorded")).toHaveLength(2);
    expect(actions.filter((action) => action === "api_price_recorded")).toHaveLength(2);
  });

  it("refuses what would be wrong or ignored, writing nothing", async () => {
    const ana = await createHousehold("Ana");
    const cash = await addCash(ana, "1000");
    const shares = await add(ana);
    const pyg = { amount: "1", currency: "PYG" };
    const attempts = [
      [balance(ana, cash, { principal: usd("1") }, "2026-12-27"), "date_in_future"],
      [balance(ana, cash, { principal: usd("1") }, "2026-02-30"), "invalid_request"],
      [balance(ana, cash, { principal: pyg }), "currency_mismatch"],
      [balance(ana, cash, { principal: usd("1"), accruedInterest: pyg }), "currency_mismatch"],
      [balance(ana, cash, { principal: usd("1"), overdue: usd("1") }), "invalid_request"],
      [balance(ana, cash, { principal: usd("1"), acruedInterest: usd("1") }), "invalid_request"],
      [balance(ana, cash, {}), "invalid_request"],
      [balance(ana, shares, { principal: usd("1") }), "position_not_found"],
      [balance(ana, "not-an-id", { principal: usd("1") }), "position_not_found"],
      [price(ana, shares, { price: usd("1") }, "2026-12-27"), "date_in_future"],
      [price(ana, shares, { price: pyg }), "currency_mismatch"],
      [price(ana, cash, { price: usd("1") }), "position_not_found"],
    ] as const;
    for (const [index, [attempt, code]] of attempts.entries()) {
      expect([index, codeOf(await attempt)]).toEqual([index, code]);
    }
    expect(await amountOf(ana, cash)).toBe("1000");
    expect(await listAudit(ana)).toEqual([]);
  });

  it("refuses a balance for a product valued from its terms", async () => {
    const ana = await createHousehold("Ana");
    const cash = await addCash(ana, "1000");
    // What makes a deposit's value come from its terms.
    const [position] = await connection.db.select().from(positions).where(eq(positions.id, cash));
    await connection.db
      .update(instruments)
      .set({ valuationMode: "accrual" })
      .where(eq(instruments.id, position?.instrumentId ?? ""));
    expect(codeOf(await balance(ana, cash, { principal: usd("1") }))).toBe("product_valued_from_terms");
  });
});

describe("another household", () => {
  it("can't be written to, not even with its ids", async () => {
    const ana = await createHousehold("Ana");
    const bruno = await createHousehold("Bruno");
    const shares = await add(ana);
    const cash = await addCash(ana, "1000");
    const own = await add(bruno);
    expect(codeOf(await post(bruno, shares, BUY, "order-1"))).toBe("position_not_found");
    expect(codeOf(await price(bruno, shares, { price: usd("1") }))).toBe("position_not_found");
    expect(codeOf(await balance(bruno, cash, { principal: usd("1") }))).toBe("position_not_found");
    expect(codeOf(await post(bruno, own, { ...BUY, moneyPositionId: cash }, "order-1"))).toBe(
      "position_not_found",
    );
    // Keys are each household's own.
    expect(codeOf(await post(ana, shares, BUY, "order-1"))).toBe("ok");
    expect(await post(bruno, own, BUY, "order-1")).toMatchObject({ value: { isRepeated: false } });
    expect(await amountOf(ana, cash)).toBe("1000");
  });
});
