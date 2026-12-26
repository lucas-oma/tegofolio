// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  activities,
  createDatabaseConnection,
  institutions,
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
import { createAccount } from "../accounts/account-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { getNetWorth } from "../net-worth/net-worth-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createInvestmentRepository } from "./investment-repository";
import {
  addInvestmentInputSchema,
  recordInvestmentEntryInputSchema,
  type AddInvestmentInput,
} from "./investment-schemas";
import {
  addInvestment,
  calculateInvestmentReturnsInBaseCurrency,
  getInvestment,
  recordInvestmentEntry,
  setPrice,
  setUnits,
  undoInvestmentEntry,
} from "./investment-service";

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

const record = (context: TenantContext, entry: Record<string, string>) =>
  recordInvestmentEntry(context, recordInvestmentEntryInputSchema.parse(entry), dependencies());

async function get(context: TenantContext, positionId: string) {
  const investment = await getInvestment(context, positionId, dependencies());
  if (!investment.ok) throw new Error(investment.error.code);
  return investment.value;
}

const codeOf = (result: { ok: true } | { ok: false; error: { code: string } }) =>
  result.ok ? "ok" : result.error.code;

async function evaluate(context: TenantContext) {
  const usd = parseCurrencyCode("USD");
  if (!usd.ok) throw new Error("USD");
  const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, asOf));
  if (!coverage.ok) throw new Error(coverage.error.code);
  const netWorth = await getNetWorth(context, coverage.value, {
    baseCurrency: usd.value,
    fxRates: createFxRateRepository(connection.db),
  });
  if (!netWorth.ok) throw new Error(netWorth.error.code);
  return { coverage: coverage.value, total: netWorth.value.total.amount.toString() };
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

describe("investments", () => {
  it("count in net worth as units times the latest price", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    expect((await evaluate(ana)).total).toBe("1100");

    const priced = await setPrice(ana, { positionId, date: "2026-12-01", price: "500" }, dependencies());
    expect(codeOf(priced)).toBe("ok");
    // The older price is kept, but today's still wins.
    expect((await evaluate(ana)).total).toBe("1100");
    await setPrice(ana, { positionId, date: asOf, price: "120.5" }, dependencies());
    expect((await evaluate(ana)).total).toBe("1205");
    expect((await get(ana, positionId)).history.prices).toHaveLength(2);
  });

  it("work out units, cost, gains and yearly return from what's recorded", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const entries = [
      { type: "buy", date: "2026-03-01", quantity: "10", amount: "1190", fee: "10" },
      { type: "split", date: "2026-06-01", ratio: "2" },
      { type: "sell", date: "2026-09-01", quantity: "20", amount: "1500", fee: "5" },
      { type: "dividend", date: "2026-10-01", amount: "30" },
      { type: "fee", date: "2026-11-01", amount: "3" },
    ];
    for (const entry of entries) expect(codeOf(await record(ana, { positionId, ...entry }))).toBe("ok");

    const { returns } = await get(ana, positionId);
    // 20 units cost 2,200; the split makes them 40 at 55; selling 20 leaves 20, which cost 1,100.
    expect(returns.holding.quantity.toString()).toBe("20");
    expect(returns.holding.cost?.amount.toString()).toBe("1100");
    expect(returns.holding.realizedGain?.amount.toString()).toBe("395");
    expect(returns.unrealizedGain?.amount.toString()).toBe("1100");
    expect(returns.income.amount.toString()).toBe("27");
    expect(returns.totalGain?.amount.toString()).toBe("1522");
    expect(returns.xirr?.isPositive()).toBe(true);
    expect((await evaluate(ana)).total).toBe("2200");
  });

  it("show the gain in the household's currency, exchange rate included", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const [usd, pyg] = [parseCurrencyCode("USD"), parseCurrencyCode("PYG")];
    if (!usd.ok || !pyg.ok) throw new Error("currency");
    const fxRates = createFxRateRepository(connection.db);
    const gainIn = async (baseCurrency: typeof usd.value) =>
      calculateInvestmentReturnsInBaseCurrency(ana, await get(ana, positionId), {
        fxRates,
        baseCurrency,
        asOf,
      });
    const setRate = async (date: string, rate: string) => {
      const rateDate = parseIsoDate(date);
      if (!rateDate.ok) throw new Error(date);
      const manual = { base: usd.value, quote: pyg.value, rateDate: rateDate.value, rate };
      await fxRates.setManualRate(ana.tenantId, manual);
    };
    expect(await gainIn(usd.value)).toBeUndefined();
    await setRate("2026-12-20", "6000");
    // The rate of the day they were bought is missing, so it isn't guessed.
    expect(await gainIn(pyg.value)).toEqual({ currency: "PYG", returns: undefined });
    await setRate("2025-12-20", "7000");
    // 1,000 × 7,000 became 1,100 × 6,000: a gain in dollars, a loss in guaraníes.
    expect((await get(ana, positionId)).returns.totalGain?.amount.toString()).toBe("100");
    expect((await gainIn(pyg.value))?.returns?.totalGain?.amount.toString()).toBe("-400000");
  });

  it("without a price, the value is unknown instead of zero", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana, { price: undefined, cost: undefined });
    const { coverage, total } = await evaluate(ana);
    expect(coverage.undetermined).toEqual([{ positionId, reason: "missing_value" }]);
    expect(total).toBe("0");
    expect((await get(ana, positionId)).returns.value).toBeUndefined();
  });

  it("can't sell more than was held on that date, nor use dates out of range", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const sell = { positionId, type: "sell", amount: "1" };
    expect(codeOf(await record(ana, { ...sell, date: "2026-02-01", quantity: "11" }))).toBe("units_not_held");
    expect(codeOf(await record(ana, { ...sell, date: "2025-12-25", quantity: "1" }))).toBe(
      "entry_before_start",
    );
    expect(codeOf(await record(ana, { ...sell, date: "2026-12-27", quantity: "1" }))).toBe("date_in_future");
    // A sale dated before another one can't leave it short either.
    expect(codeOf(await record(ana, { ...sell, date: "2026-05-01", quantity: "10" }))).toBe("ok");
    expect(codeOf(await record(ana, { ...sell, date: "2026-02-01", quantity: "1" }))).toBe("units_not_held");
    expect((await get(ana, positionId)).history.entries).toHaveLength(1);
  });

  it("two sales at the same time can't both use the same units", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const sell = { positionId, type: "sell", date: "2026-05-01", quantity: "10", amount: "1000" };
    const codes = (await Promise.all([record(ana, sell), record(ana, sell)])).map(codeOf);
    expect(codes.sort()).toEqual(["ok", "units_not_held"]);
  });

  it("undo by reversing, unless a later sale needs those units", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    await record(ana, {
      positionId,
      type: "buy",
      date: "2026-02-01",
      quantity: "5",
      amount: "500",
      fee: "2",
    });
    await record(ana, { positionId, type: "sell", date: "2026-03-01", quantity: "12", amount: "1300" });
    const [purchase, sale] = (await get(ana, positionId)).history.entries;
    if (purchase === undefined || sale === undefined) throw new Error("entries");
    const undo = (activityId: string) => undoInvestmentEntry(ana, { positionId, activityId }, dependencies());

    expect(codeOf(await undo(purchase.activityId))).toBe("units_sold_later");
    expect(codeOf(await undo(sale.activityId))).toBe("ok");
    expect(codeOf(await undo(purchase.activityId))).toBe("ok");
    expect(codeOf(await undo(purchase.activityId))).toBe("not_found");

    const { returns, history } = await get(ana, positionId);
    expect(history.entries).toEqual([]);
    expect(returns.holding.quantity.toString()).toBe("10");
    // Nothing is deleted from the ledger: two entries and their two reversals, with the same figures.
    const ledger = await connection.db.select().from(activities).where(eq(activities.positionId, positionId));
    expect(ledger).toHaveLength(4);
    const reversal = ledger.find(({ reversesActivityId }) => reversesActivityId === purchase.activityId);
    expect(Number(reversal?.quantity)).toBe(5);
    expect(Number(reversal?.feeAmount)).toBe(2);
  });

  it("change the units by hand only while nothing is recorded", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const change = (date: string, quantity: string) =>
      setUnits(ana, { positionId, date, quantity, cost: "1300" }, dependencies());
    expect(codeOf(await change("2025-12-01", "3"))).toBe("entry_before_start");
    expect(codeOf(await change("2026-06-01", "12"))).toBe("ok");
    const { returns } = await get(ana, positionId);
    expect(returns.holding.quantity.toString()).toBe("12");
    expect(returns.totalGain?.amount.toString()).toBe("20");
    // When they were bought isn't known any more, so there's no yearly return.
    expect(returns.xirr).toBeUndefined();

    await record(ana, { positionId, type: "dividend", date: "2026-07-01", amount: "5" });
    expect(codeOf(await change("2026-08-01", "15"))).toBe("investment_has_entries");
  });

  it("aren't updated as plain balances", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana);
    const listed = await createBalanceRepository(connection.db).listPositionsWithLatestBalance(ana.tenantId);
    expect(listed.map((position) => [position.positionId, position.latest?.principalAmount])).toEqual([
      [positionId, "1100"],
    ]);
  });

  it("at a broker are covered by its custody protection, from their market value", async () => {
    const ana = await createHousehold("Ana");
    const [broker] = await connection.db
      .insert(institutions)
      .values({
        name: "Test broker",
        jurisdictionCode: "us",
        type: "broker",
        origin: "user",
        tenantId: ana.tenantId,
      })
      .returning({ id: institutions.id });
    if (broker === undefined) throw new Error("broker");
    const account = await createAccount(
      ana,
      { name: "At the broker", kind: "brokerage", institutionId: broker.id },
      {
        accounts: createAccountRepository(connection.db),
        institutions: createInstitutionRepository(connection.db),
      },
    );
    if (!account.ok) throw new Error(account.error.code);
    await add(ana, { accountId: account.value.accountId, quantity: "10000", cost: "1", price: "60" });
    const { coverage } = await evaluate(ana);
    expect(coverage.undetermined).toEqual([]);
    // 10,000 × 60 = 600,000 against a cap of 500,000; what they cost doesn't matter.
    expect(
      coverage.totals.map(({ covered, uncovered }) => [
        covered.amount.toString(),
        uncovered.amount.toString(),
      ]),
    ).toEqual([["500000", "100000"]]);
  });

  it("take money from a product and return it, only when the person says so", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await add(ana, { price: "0" });
    const cashId = await addCash(ana, "1000");
    const trade = { positionId, type: "buy", date: "2026-03-01", quantity: "1", fee: "10" };

    expect(codeOf(await record(ana, { ...trade, amount: "50" }))).toBe("ok");
    expect((await evaluate(ana)).total).toBe("1000");
    const linked = { ...trade, moneyPositionId: cashId };
    expect(codeOf(await record(ana, { ...linked, amount: "991" }))).toBe("not_enough_money");
    expect((await get(ana, positionId)).history.entries).toHaveLength(1);
    expect(codeOf(await record(ana, { ...linked, amount: "300" }))).toBe("ok");
    expect((await evaluate(ana)).total).toBe("690");

    const sale = { ...linked, type: "sell", date: "2026-04-01", amount: "400" };
    expect(codeOf(await record(ana, sale))).toBe("ok");
    const dividend = {
      positionId,
      moneyPositionId: cashId,
      type: "dividend",
      date: "2026-02-01",
      amount: "5",
    };
    expect(codeOf(await record(ana, dividend))).toBe("ok");
    expect((await evaluate(ana)).total).toBe("1085");

    const { history, moneyProducts } = await get(ana, positionId);
    expect(moneyProducts.size).toBe(3);
    for (const { activityId } of history.entries.toReversed()) {
      expect(codeOf(await undoInvestmentEntry(ana, { positionId, activityId }, dependencies()))).toBe("ok");
    }
    expect((await evaluate(ana)).total).toBe("1000");
  });

  it("can't use another household's product, or one in another currency, for the money", async () => {
    const ana = await createHousehold("Ana");
    const eva = await createHousehold("Eva");
    const positionId = await add(ana);
    const dividend = { positionId, type: "dividend", date: "2026-07-01", amount: "5" };
    for (const moneyPositionId of [
      await addCash(eva, "1000"),
      await addCash(ana, "1000", "PYG"),
      positionId,
    ]) {
      expect(codeOf(await record(ana, { ...dividend, moneyPositionId }))).toBe("position_not_found");
    }
    expect((await get(ana, positionId)).history.entries).toEqual([]);
    expect((await evaluate(eva)).total).toBe("1000");
  });

  it("can't be seen or changed by another household", async () => {
    const ana = await createHousehold("Ana");
    const eva = await createHousehold("Eva");
    const accountId = await addAccount(ana);
    const positionId = await add(ana, { accountId });
    await record(ana, { positionId, type: "dividend", date: "2026-07-01", amount: "5" });
    const [dividend] = (await get(ana, positionId)).history.entries;
    if (dividend === undefined) throw new Error("dividend");

    const attempts = [
      await getInvestment(eva, positionId, dependencies()),
      await record(eva, { positionId, type: "fee", date: "2026-07-01", amount: "5" }),
      await undoInvestmentEntry(eva, { positionId, activityId: dividend.activityId }, dependencies()),
      await setPrice(eva, { positionId, date: "2026-07-01", price: "1" }, dependencies()),
      await setUnits(eva, { positionId, date: "2026-07-01", quantity: "1" }, dependencies()),
    ];
    expect(attempts.map(codeOf)).toEqual(attempts.map(() => "position_not_found"));
    await expect(add(eva, { accountId })).rejects.toThrow("account_not_found");

    const after = await get(ana, positionId);
    expect(after.history.entries).toHaveLength(1);
    expect(after.history.prices).toHaveLength(1);
    expect((await evaluate(eva)).total).toBe("0");
  });
});
