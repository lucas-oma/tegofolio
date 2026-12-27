// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  findBusinessDayCalendar,
  fxRates,
  tenants,
  users,
  type CalendarReference,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createOwnerRepository } from "../accounts/owner-repository";
import { addAccountOwner } from "../accounts/owner-service";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { addDepositInputSchema } from "../fixed-income/deposit-schemas";
import { addDeposit } from "../fixed-income/deposit-service";
import { createReturnsRepository } from "../fixed-income/returns-repository";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createInvestmentRepository } from "../investments/investment-repository";
import { addInvestmentInputSchema } from "../investments/investment-schemas";
import { addInvestment, setPrice } from "../investments/investment-service";
import { createPerformanceRepository } from "./performance-repository";
import { getPerformance, groupGains } from "./performance-service";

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

const START = isoDate("2025-12-24");
const pyg = parseCurrencyCode("PYG");
if (!pyg.ok) throw new Error("PYG");
const PYG = pyg.value;

const loadCalendar = (reference: CalendarReference) => findBusinessDayCalendar(connection.db, reference);

/** 100,000,000 at 10% a year, paid at the end. */
async function addYearlyDeposit(context: TenantContext, accountId: string, name: string): Promise<void> {
  const added = await addDeposit(
    context,
    addDepositInputSchema.parse({
      accountId,
      instrumentType: "time_deposit",
      name,
      currency: "PYG",
      principalAmount: "100000000",
      annualRatePercent: "10",
      startDate: START,
      maturityDate: "2027-12-24",
      couponFrequency: "at_maturity",
      dayCount: "act_365_fixed",
      compounding: "simple",
      businessDayConvention: "none",
      earlyRedemption: { type: "not_allowed" },
    }),
    {
      accounts: createAccountRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
      deposits: createDepositRepository(connection.db),
      cashflows: createCashflowRepository(connection.db),
      loadCalendar,
      asOf: AS_OF,
    },
  );
  if (!added.ok) throw new Error(added.error.code);
}

/** Ten units that cost 1,000 dollars and are worth 1,200 a year later. */
async function addFund(
  context: TenantContext,
  accountId: string,
  cost: string | undefined,
  currency = "USD",
): Promise<void> {
  const investments = createInvestmentRepository(connection.db);
  const added = await addInvestment(
    context,
    addInvestmentInputSchema.parse({
      accountId,
      instrumentType: "etf",
      name: "World fund",
      currency,
      date: START,
      quantity: "10",
      cost,
      price: "120",
    }),
    { accounts: createAccountRepository(connection.db), investments, asOf: AS_OF },
  );
  if (!added.ok) throw new Error(added.error.code);
  const { positionId } = added.value;
  const priced = await setPrice(
    context,
    { positionId, date: START, price: "100" },
    { investments, asOf: AS_OF },
  );
  if (!priced.ok) throw new Error(priced.error.code);
}

async function setRates(context: TenantContext, base = "USD"): Promise<void> {
  const rate = (rateDate: string, value: string) => ({
    origin: "manual",
    source: "manual",
    tenantId: context.tenantId,
    base,
    quote: "PYG",
    rateDate,
    rate: value,
  });
  await connection.db.insert(fxRates).values([rate(START, "7000"), rate(AS_OF, "6500")]);
}

const evaluate = (context: TenantContext, from?: IsoDate) =>
  getPerformance(
    context,
    { from, asOf: AS_OF },
    {
      performance: createPerformanceRepository(connection.db),
      owners: createOwnerRepository(connection.db),
      fxRates: createFxRateRepository(connection.db),
      baseCurrency: PYG,
      returns: createReturnsRepository(connection.db),
      loadCalendar,
      frozen: new Map(),
    },
  );

describe("how the household's products did (ADR-0037 §5)", () => {
  it("adds up each product's gain at its own days' exchange rates, and only the household's part", async () => {
    const ana = await createHousehold("Ana");
    const own = await openAccount(ana, "Own", null);
    const shared = await openAccount(ana, "Shared", null);
    const accounts = createOwnerRepository(connection.db);
    const owner = await addAccountOwner(ana, { kind: "external", accountId: shared, name: "Eva" }, accounts);
    if (!owner.ok) throw new Error(owner.error.code);
    await addYearlyDeposit(ana, own, "Deposit");
    await addYearlyDeposit(ana, shared, "Shared deposit");
    await addFund(ana, own, "1000");
    await setRates(ana);

    const { gains, total, leftOut, risks, withoutRisk } = await evaluate(ana);
    // The fund: 1,200 × 6,500 − 1,000 × 7,000.
    expect(gains.map(({ name, gain }) => [name, gain.amount.toFixed(0)])).toEqual([
      ["Deposit", "10000000"],
      ["Shared deposit", "5000000"],
      ["World fund", "800000"],
    ]);
    expect(total.amount.toFixed(0)).toBe("15800000");
    expect(leftOut).toEqual([]);
    expect(groupGains(gains, "account").map(({ name, gain }) => [name, gain.amount.toFixed(0)])).toEqual([
      ["Own", "10800000"],
      ["Shared", "5000000"],
    ]);
    // Two prices say nothing about risk.
    expect(risks).toEqual([]);
    expect(withoutRisk).toEqual(["World fund"]);

    const bruno = await evaluate(await createHousehold("Bruno"));
    expect(bruno).toMatchObject({ gains: [], leftOut: [], inflation: [], comparisons: [], withoutRisk: [] });
  });

  it("compares with official inflation, and with a product the household holds", async () => {
    const ana = await createHousehold("Ana");
    const account = await openAccount(ana, "Own", null);
    await addYearlyDeposit(ana, account, "Deposit");
    await addFund(ana, account, "1000");
    await setRates(ana);

    const { inflation, comparisons } = await evaluate(ana);
    expect(inflation.map(({ currency, result }) => [currency, result.status])).toEqual([
      ["PYG", "compared"],
      ["USD", "compared"],
    ]);
    const [pyg, usd] = inflation;
    if (pyg?.result.status !== "compared") throw new Error("not compared");
    // 100,000,000 × 142.3 (November 2026, the last published) ÷ 138.9 (December 2025).
    expect(pyg.result.comparison.indexValue.amount.toFixed(0)).toBe("102447804");
    if (usd?.result.status !== "compared") throw new Error("not compared");
    // 1,000 × 336.040 (November 2026, the last published) ÷ 324.054 (December 2025).
    expect(usd.result.comparison.indexValue.amount.toFixed(2)).toBe("1036.99");
    expect(usd.result.comparison.difference.amount.toFixed(2)).toBe("163.01");
    expect(usd.result.comparison.yearly?.own.toFixed(4)).toBe("0.2000");
    // 107,000,000 put in × 1.2 × 6,500 ÷ 7,000, against 110,000,000 + 7,800,000.
    expect(
      comparisons.map(({ name, comparison }) => [name, comparison.difference.amount.toFixed(0)]),
    ).toEqual([["World fund", "-1428571"]]);
  });

  it("says so when a currency has no official figures", async () => {
    const ana = await createHousehold("Ana");
    await addFund(ana, await openAccount(ana, "Own", null), "1000", "EUR");
    await setRates(ana, "EUR");
    expect((await evaluate(ana)).inflation).toEqual([{ currency: "EUR", result: { status: "no_index" } }]);
  });

  it("a shorter period starts from what each product was worth then", async () => {
    const ana = await createHousehold("Ana");
    await addYearlyDeposit(ana, await openAccount(ana, "Own", null), "Deposit");
    const { gains } = await evaluate(ana, isoDate("2026-07-24"));
    // 153 of 365 days.
    expect(gains[0]?.gain.amount.toFixed(0)).toBe("4191781");
  });

  it("names what it can't work out instead of guessing", async () => {
    const ana = await createHousehold("Ana");
    const account = await openAccount(ana, "Own", null);
    await addFund(ana, account, undefined);
    expect((await evaluate(ana)).leftOut).toEqual([{ name: "World fund", reason: "missing_data" }]);

    const eva = await createHousehold("Eva");
    await addFund(eva, await openAccount(eva, "Own", null), "1000");
    const { gains, leftOut } = await evaluate(eva);
    expect(gains).toEqual([]);
    expect(leftOut).toEqual([{ name: "World fund", reason: "missing_fx_rate" }]);
  });
});
