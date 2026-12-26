// SPDX-License-Identifier: AGPL-3.0-only
import {
  addDays,
  createMoney,
  err,
  ok,
  parseEntityId,
  parseIsoDate,
  type InstrumentType,
  type IsoDate,
} from "@tego/core";
import {
  createDatabaseConnection,
  instruments,
  prices,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations } from "@tego/db/tooling";
import { type MarketDataProvider, type ProviderError } from "@tego/providers";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createInvestmentRepository } from "./investment-repository";
import { addInvestmentInputSchema, recordInvestmentEntryInputSchema } from "./investment-schemas";
import { addInvestment, getInvestment, recordInvestmentEntry, setPrice } from "./investment-service";
import { createPriceBatch } from "./price-job";
import { followPrice, searchPriceSource, stopFollowingPrice } from "./price-source-service";
import { createSourcePriceRepository } from "./source-price-repository";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

const toDate = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const today = toDate("2026-12-26");
const tomorrow = toDate("2026-12-27");

type Answer = Record<string, string> | ProviderError["code"];

/** A source with these prices by symbol (coins as `crypto:BTC`), and the symbols it was asked for. */
function createSource(answers: Record<string, Answer>) {
  const asked: string[] = [];
  const fail = (code: ProviderError["code"]) => err({ code, providerId: "example", message: code });
  const provider: MarketDataProvider = {
    id: "example",
    kind: "market_data",
    getSource: (type: InstrumentType) => (type === "crypto" ? "example_crypto" : "example"),
    searchInstruments: () => Promise.resolve(fail("rate_limited")),
    fetchDailyPrices: ({ symbol, instrumentType, currency, before }) => {
      const key = instrumentType === "crypto" ? `crypto:${symbol}` : symbol;
      asked.push(key);
      const answer = answers[key] ?? "not_found";
      if (typeof answer === "string") return Promise.resolve(fail(answer));
      const source = provider.getSource(instrumentType);
      return Promise.resolve(
        ok(
          Object.entries(answer)
            .map(([date, price]) => ({
              symbol,
              source,
              date: toDate(date),
              price: createMoney(price, currency),
            }))
            .filter(({ date }) => date < before),
        ),
      );
    },
  };
  return { provider, asked };
}

const dependencies = (marketData: MarketDataProvider | undefined, asOf = today) => ({
  investments: createInvestmentRepository(connection.db),
  accounts: createAccountRepository(connection.db),
  balances: createBalanceRepository(connection.db),
  resolutions: createResolutionRepository(connection.db),
  sourcePrices: createSourcePriceRepository(connection.db),
  marketData,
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

async function add(context: TenantContext, changes: Record<string, string> = {}): Promise<string> {
  const institutions = createInstitutionRepository(connection.db);
  const { accounts } = dependencies(undefined);
  const account = await createAccount(
    context,
    { name: "Broker", kind: "brokerage" },
    { accounts, institutions },
  );
  if (!account.ok) throw new Error(account.error.code);
  const input = addInvestmentInputSchema.parse({
    accountId: account.value.accountId,
    instrumentType: "stock",
    name: "Example",
    currency: "USD",
    date: "2026-01-01",
    quantity: "10",
    ...changes,
  });
  const added = await addInvestment(context, input, dependencies(undefined));
  if (!added.ok) throw new Error(added.error.code);
  return added.value.positionId;
}

const follow = (
  context: TenantContext,
  positionId: string,
  symbol: string,
  source: MarketDataProvider | undefined,
  priceUnit = "USD",
) => followPrice(context, { positionId, symbol, priceUnit }, dependencies(source));

/** A new investment that follows `symbol` since `today`. */
async function addFollowing(context: TenantContext, symbol: string): Promise<string> {
  const positionId = await add(context);
  const followed = await follow(
    context,
    positionId,
    symbol,
    createSource({ [symbol]: { "2026-12-24": "1" } }).provider,
  );
  if (!followed.ok) throw new Error(followed.error.code);
  return positionId;
}

async function get(context: TenantContext, positionId: string) {
  const investment = await getInvestment(context, positionId, dependencies(undefined));
  if (!investment.ok) throw new Error(investment.error.code);
  return investment.value;
}

const listPrices = async (context: TenantContext, positionId: string) =>
  (await get(context, positionId)).history.prices.map(({ date, price, isManual }) => [
    date,
    price.amount.toString(),
    isManual ? "typed" : "automatic",
  ]);

const codeOf = (result: { ok: true } | { ok: false; error: { code: string } }) =>
  result.ok ? "ok" : result.error.code;

async function runJob(provider: MarketDataProvider, { asOf = tomorrow, dailyRequests = 25 } = {}) {
  let pauses = 0;
  const processBatch = createPriceBatch({
    provider,
    sourcePrices: createSourcePriceRepository(connection.db),
    dailyRequests,
    pause: () => {
      pauses += 1;
      return Promise.resolve();
    },
  });
  return { ...(await processBatch({ asOf, batchSize: 1000 })), pauses };
}

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 4,
  });
  await runMigrations(connection.db);
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

// The job works for every household at once, so each test starts with nothing followed.
beforeEach(async () => {
  await connection.db.update(instruments).set({ priceSource: null, priceCheckedOn: null });
  await connection.db.delete(prices);
});

describe("choosing an automatic price", () => {
  it("values the investment at once, and a typed price wins on its date", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const { provider } = createSource({ EXMP: { "2026-12-24": "12.5", "2026-12-23": "12" } });
    expect(codeOf(await follow(ana, positionId, "EXMP", provider))).toBe("ok");
    const investment = await get(ana, positionId);
    expect(investment.symbol).toBe("EXMP");
    expect(investment.returns.value?.amount.toString()).toBe("125");

    await setPrice(ana, { positionId, date: "2026-12-24", price: "13" }, dependencies(provider));
    expect(await listPrices(ana, positionId)).toEqual([
      ["2026-12-24", "13", "typed"],
      ["2026-12-23", "12", "automatic"],
    ]);
  });

  it("refuses another currency, symbols without prices and a service that fails, changing nothing", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const { provider, asked } = createSource({
      PENCE: { "2026-12-24": "450" },
      EMPTY: {},
      BUSY: "rate_limited",
      DOWN: "unavailable",
    });
    expect(codeOf(await follow(ana, positionId, "PENCE", provider, "GBX"))).toBe("price_unit_mismatch");
    expect(asked).toEqual([]);
    expect(codeOf(await follow(ana, positionId, "EMPTY", provider))).toBe("price_symbol_not_found");
    expect(codeOf(await follow(ana, positionId, "OTHER", provider))).toBe("price_symbol_not_found");
    expect(codeOf(await follow(ana, positionId, "BUSY", provider))).toBe("price_service_limit");
    expect(codeOf(await follow(ana, positionId, "DOWN", provider))).toBe("price_service_unavailable");
    expect(await get(ana, positionId)).toMatchObject({ priceSource: null, symbol: null });
    expect(await listPrices(ana, positionId)).toEqual([]);
  });

  it("asks nothing when automatic prices are off", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    expect(codeOf(await follow(ana, positionId, "EXMP", undefined))).toBe("automatic_prices_off");
    const search = await searchPriceSource(ana, { query: "example" }, { marketData: undefined });
    expect(codeOf(search)).toBe("automatic_prices_off");
  });

  it("never mixes a coin with a fund of the same symbol", async () => {
    const ana = await createHousehold("Ana");
    const fund = await add(ana, { instrumentType: "etf" });
    const coin = await add(ana, { instrumentType: "crypto" });
    const { provider } = createSource({
      BTC: { "2026-12-24": "40" },
      "crypto:BTC": { "2026-12-24": "90000" },
    });
    expect(codeOf(await follow(ana, fund, "BTC", provider))).toBe("ok");
    expect(codeOf(await follow(ana, coin, "btc", provider))).toBe("ok");
    expect(await listPrices(ana, fund)).toEqual([["2026-12-24", "40", "automatic"]]);
    expect(await listPrices(ana, coin)).toEqual([["2026-12-24", "90000", "automatic"]]);
  });

  it("saves a coin's whole history, and reads what's near the time it was held", async () => {
    const ana = await createHousehold("Ana");
    const coin = await add(ana, { instrumentType: "crypto" });
    const days = Array.from({ length: 2500 }, (_, index) => addDays(toDate("2026-12-25"), -index));
    const { provider } = createSource({ "crypto:COIN": Object.fromEntries(days.map((day) => [day, "5"])) });
    expect(codeOf(await follow(ana, coin, "COIN", provider))).toBe("ok");
    expect(await connection.db.$count(prices)).toBe(2500);
    // Held since 1 January, with 100 days before that.
    expect((await listPrices(ana, coin)).at(-1)).toEqual(["2025-09-23", "5", "automatic"]);
  });

  it("keeps the last price when going back to typing them", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const { provider } = createSource({ EXMP: { "2026-12-24": "12.5", "2026-12-23": "12" } });
    await follow(ana, positionId, "EXMP", provider);
    expect(codeOf(await stopFollowingPrice(ana, { positionId }, dependencies(provider)))).toBe("ok");
    expect(await listPrices(ana, positionId)).toEqual([["2026-12-24", "12.5", "typed"]]);
    expect((await get(ana, positionId)).priceSource).toBeNull();
  });

  it("can't be changed by another household", async () => {
    const ana = await createHousehold("Ana");
    const eva = await createHousehold("Eva");
    const positionId = await addFollowing(ana, "EXMP");
    const { provider } = createSource({ OTHER: { "2026-12-24": "1" } });
    expect(codeOf(await follow(eva, positionId, "OTHER", provider))).toBe("position_not_found");
    expect(codeOf(await stopFollowingPrice(eva, { positionId }, dependencies(provider)))).toBe(
      "position_not_found",
    );
    expect(await get(ana, positionId)).toMatchObject({ priceSource: "example", symbol: "EXMP" });
  });
});

describe("the daily prices job", () => {
  it("asks once per symbol for every household, fills missed days and corrects changed ones", async () => {
    const ana = await createHousehold("Ana");
    const eva = await createHousehold("Eva");
    const [ofAna, ofEva] = [await addFollowing(ana, "EXMP"), await addFollowing(eva, "EXMP")];
    const { provider, asked } = createSource({
      EXMP: { "2026-12-27": "9", "2026-12-26": "3", "2026-12-25": "2", "2026-12-24": "1.5" },
    });
    expect(await runJob(provider)).toEqual({ processedCount: 1, failedCount: 0, isDone: true, pauses: 0 });
    expect(asked).toEqual(["EXMP"]);
    // The day under way is left out.
    const expected = [
      ["2026-12-26", "3", "automatic"],
      ["2026-12-25", "2", "automatic"],
      ["2026-12-24", "1.5", "automatic"],
    ];
    expect(await listPrices(ana, ofAna)).toEqual(expected);
    expect(await listPrices(eva, ofEva)).toEqual(expected);

    expect(await runJob(provider)).toMatchObject({ processedCount: 0 });
    expect(asked).toEqual(["EXMP"]);
  });

  it("takes turns within the daily limit, leaving some requests for searches", async () => {
    const ana = await createHousehold("Ana");
    for (const symbol of ["A", "B", "C", "D", "E", "F"]) await addFollowing(ana, symbol);
    const day = { "2026-12-24": "1" };
    const { provider, asked } = createSource({ A: day, B: day, C: day, D: day, E: day, F: day });
    // 5 a day, one of them for searches.
    expect(await runJob(provider, { dailyRequests: 5 })).toMatchObject({ processedCount: 4, pauses: 3 });
    expect(asked.splice(0)).toEqual(["A", "B", "C", "D"]);
    // Again on the same day: the limit was used.
    await runJob(provider, { dailyRequests: 5 });
    expect(asked).toEqual([]);
    await runJob(provider, { dailyRequests: 5, asOf: toDate("2026-12-28") });
    expect(asked).toEqual(["E", "F", "A", "B"]);
  });

  it("keeps the last price when it fails, and one symbol can't hold back the rest", async () => {
    const ana = await createHousehold("Ana");
    const failing = await addFollowing(ana, "A");
    const refused = await addFollowing(ana, "B");
    const working = await addFollowing(ana, "C");
    const { provider } = createSource({ A: "unavailable", B: "rate_limited", C: { "2026-12-26": "7" } });
    expect(await runJob(provider)).toMatchObject({ processedCount: 1, failedCount: 2 });
    expect(await listPrices(ana, failing)).toEqual([["2026-12-24", "1", "automatic"]]);
    expect(await listPrices(ana, refused)).toEqual([["2026-12-24", "1", "automatic"]]);
    expect((await listPrices(ana, working))[0]).toEqual(["2026-12-26", "7", "automatic"]);
  });

  it("stops after two refusals in a row", async () => {
    const ana = await createHousehold("Ana");
    for (const symbol of ["A", "B", "C"]) await addFollowing(ana, symbol);
    const { provider, asked } = createSource({ A: "rate_limited", B: "rate_limited" });
    expect(await runJob(provider)).toMatchObject({ processedCount: 0, failedCount: 2 });
    expect(asked).toEqual(["A", "B"]);
  });
});

describe("a possible split", () => {
  const jump = { "2026-12-24": "50", "2026-12-23": "100" };

  it("is asked about until it's recorded", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const { provider } = createSource({ EXMP: jump });
    await follow(ana, positionId, "EXMP", provider);
    expect((await get(ana, positionId)).possibleSplit).toMatchObject({ date: "2026-12-24" });
    const split = recordInvestmentEntryInputSchema.parse({
      positionId,
      type: "split",
      date: "2026-12-24",
      ratio: "2",
    });
    expect(codeOf(await recordInvestmentEntry(ana, split, dependencies(provider)))).toBe("ok");
    expect((await get(ana, positionId)).possibleSplit).toBeUndefined();
  });

  it("isn't asked about for coins, nor for a jump of over a month ago", async () => {
    const ana = await createHousehold("Ana");
    const coin = await add(ana, { instrumentType: "crypto" });
    const share = await add(ana);
    const { provider } = createSource({
      "crypto:COIN": jump,
      OLD: { "2026-12-24": "50", "2026-11-20": "50", "2026-11-19": "100" },
    });
    await follow(ana, coin, "COIN", provider);
    await follow(ana, share, "OLD", provider);
    expect((await get(ana, coin)).possibleSplit).toBeUndefined();
    expect((await get(ana, share)).possibleSplit).toBeUndefined();
  });
});
