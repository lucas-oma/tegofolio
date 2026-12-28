// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  findBusinessDayCalendar,
  fxRates,
  institutions,
  institutionStatusEvents,
  resolutionEvents,
  tenants,
  users,
  type CalendarReference,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { loadPriceIndex } from "@tego/jurisdictions-loader/price-index";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { fillHousehold, FILLED_ON } from "../../test-support/fill-household";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createOwnerRepository } from "../accounts/owner-repository";
import { addAccountOwner } from "../accounts/owner-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createCalendarRepository } from "../fixed-income/calendar-repository";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { addDepositInputSchema } from "../fixed-income/deposit-schemas";
import { addDeposit } from "../fixed-income/deposit-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createInvestmentRepository } from "../investments/investment-repository";
import { addInvestmentInputSchema } from "../investments/investment-schemas";
import { addInvestment, setPrice } from "../investments/investment-service";
import { getNetWorth } from "../net-worth/net-worth-service";
import { findRecentInflation, getProjectionStart } from "./projection-service";
import { getRolloverStart } from "./rollover-service";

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
async function addYearlyDeposit(
  context: TenantContext,
  accountId: string,
  name: string,
  options: {
    readonly startDate?: string;
    readonly maturityDate?: string;
    readonly currency?: string;
    readonly principalAmount?: string;
    readonly annualRatePercent?: string;
  } = {},
): Promise<void> {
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
      ...options,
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

const dependencies = (asOf: IsoDate) => ({
  ...createCoverageDependencies(connection.db, asOf),
  calendar: createCalendarRepository(connection.db),
  baseCurrency: PYG,
});

const startOf = async (context: TenantContext, asOf = AS_OF) => {
  const start = await getProjectionStart(context, dependencies(asOf));
  if (start.status !== "ready") throw new Error(start.status);
  return start;
};

async function addDebt(context: TenantContext, accountId: string, amount: string): Promise<void> {
  const input = addBalanceInputSchema.parse({
    accountId,
    instrumentType: "liability",
    name: "Loan",
    currency: "PYG",
    asOfDate: "2026-12-01",
    principalAmount: amount,
  });
  const added = await addBalance(context, input, {
    accounts: createAccountRepository(connection.db),
    balances: createBalanceRepository(connection.db),
    institutions: createInstitutionRepository(connection.db),
  });
  if (!added.ok) throw new Error(added.error.code);
}

describe("what a projection starts from", () => {
  it("has nothing without products", async () => {
    const context = await createHousehold("Empty");
    expect(await getProjectionStart(context, dependencies(AS_OF))).toEqual({ status: "empty" });
  });

  it("follows a deposit until it's paid, and keeps the rest apart", async () => {
    const context = await createHousehold("Ana");
    const accountId = await openAccount(context, "Home", null);
    await addYearlyDeposit(context, accountId, "Deposit");
    await addFund(context, accountId, "1000");
    await setRates(context);
    await addDebt(context, accountId, "3000000");
    const { data } = await startOf(context);
    expect(data).toMatchObject({ currency: "PYG", growing: "7800000", property: "0", fixed: "-3000000" });
    expect(data.months).toHaveLength(361);
    expect(data.months[0]).toEqual({ date: AS_OF, held: "110000000", principal: "0", interest: "0" });
    // 182 days of the second year.
    expect(data.months[6]).toMatchObject({ date: "2027-06-24", principal: "0", interest: "0" });
    expect(Number(data.months[6]?.held)).toBeCloseTo(110_000_000 + (10_000_000 * 182) / 365, 4);
    expect(data.months[12]).toEqual({
      date: "2027-12-24",
      held: "0",
      principal: "100000000",
      interest: "20000000",
    });
    expect(
      data.months
        .slice(13)
        .every((month) => [month.held, month.principal, month.interest].every((part) => part === "0")),
    ).toBe(true);
  });

  it("counts only the household's part of a shared account", async () => {
    const context = await createHousehold("Eva");
    const accountId = await openAccount(context, "Shared", null);
    await addYearlyDeposit(context, accountId, "Deposit");
    const added = await addAccountOwner(
      context,
      { kind: "external", accountId, name: "Friend" },
      createOwnerRepository(connection.db),
    );
    if (!added.ok) throw new Error(added.error.code);
    const { data } = await startOf(context);
    expect(data.months[0]?.held).toBe("55000000");
    expect(data.months[12]).toMatchObject({ principal: "50000000", interest: "10000000" });
  });

  it("doesn't guess when a late payment will arrive", async () => {
    const context = await createHousehold("Leo");
    const accountId = await openAccount(context, "Home", null);
    await addYearlyDeposit(context, accountId, "Matured", {
      startDate: "2025-12-01",
      maturityDate: "2026-12-01",
    });
    const { data } = await startOf(context);
    expect(data.fixed).toBe("110000000");
    expect(data.months[0]?.held).toBe("0");
  });

  it("counts the principal of a deposit that hasn't started, as net worth does", async () => {
    const context = await createHousehold("Mia");
    const accountId = await openAccount(context, "Home", null);
    await addYearlyDeposit(context, accountId, "Next month", {
      startDate: "2027-01-24",
      maturityDate: "2028-01-24",
    });
    const { data } = await startOf(context);
    expect(data.months[0]?.held).toBe("100000000");
    expect(data.months[1]?.held).toBe("100000000");
    expect(data.months[13]).toMatchObject({ held: "0", principal: "100000000", interest: "10000000" });
  });

  it("says which exchange rate is missing", async () => {
    const context = await createHousehold("Noa");
    await addFund(context, await openAccount(context, "Home", null), "1000", "EUR");
    expect(await getProjectionStart(context, dependencies(AS_OF))).toEqual({
      status: "missing_fx_rate",
      currencies: ["EUR"],
    });
  });

  it("adds up to today's net worth with every kind of product, failures included", async () => {
    const context = await fillHousehold(connection.db, await createHousehold("Full"));
    const coverage = await getHouseholdCoverage(context, dependencies(FILLED_ON));
    if (!coverage.ok) throw new Error(coverage.error.code);
    const netWorth = await getNetWorth(context, coverage.value, dependencies(FILLED_ON));
    if (!netWorth.ok) throw new Error(netWorth.error.code);
    const { data } = await startOf(context, FILLED_ON);
    const total = [data.growing, data.property, data.fixed, data.months[0]?.held ?? ""].reduce(
      (sum, part) => sum.plus(part),
      new Decimal(0),
    );
    expect(total.toFixed(4)).toBe(netWorth.value.total.amount.toFixed(4));
  });
});

describe("what a rollover simulation starts from", () => {
  it("has nothing without deposits", async () => {
    const context = await createHousehold("Only a fund");
    await addFund(context, await openAccount(context, "Home", null), "1000");
    expect(await getRolloverStart(context, dependencies(AS_OF))).toEqual({ currencies: [], leftOut: [] });
  });

  it("separates currencies without needing exchange rates, and averages rates by principal", async () => {
    const context = await createHousehold("Two currencies");
    const accountId = await openAccount(context, "Home", null);
    await addYearlyDeposit(context, accountId, "Large");
    await addYearlyDeposit(context, accountId, "Small", {
      principalAmount: "25000000",
      annualRatePercent: "5",
    });
    await addYearlyDeposit(context, accountId, "Dollars", {
      currency: "USD",
      principalAmount: "1000",
      annualRatePercent: "4",
    });
    const { currencies, leftOut } = await getRolloverStart(context, dependencies(AS_OF));
    expect(leftOut).toEqual([]);
    // (100 × 10% + 25 × 5%) / 125 = 9%.
    expect(currencies.map(({ currency, averageRate }) => [currency, averageRate?.toString()])).toEqual([
      ["PYG", "0.09"],
      ["USD", "0.04"],
    ]);
    expect(currencies[0]?.months[12]).toMatchObject({
      held: "0",
      principal: "125000000",
      interest: "22500000",
    });
    expect(currencies[1]?.months[12]).toMatchObject({ held: "0", principal: "1000", interest: "80" });
  });

  it("names the deposits nobody knows when will pay", async () => {
    const context = await createHousehold("Late");
    const dates = { startDate: "2025-12-01", maturityDate: "2026-12-01" };
    await addYearlyDeposit(context, await openAccount(context, "Home", null), "Matured", dates);
    expect(await getRolloverStart(context, dependencies(AS_OF))).toEqual({
      currencies: [],
      leftOut: ["Matured"],
    });
  });

  it("leaves out money at a failed institution", async () => {
    const context = await createHousehold("Failure");
    const { tenantId } = context;
    const [institution] = await connection.db
      .insert(institutions)
      .values({ origin: "user", tenantId, jurisdictionCode: "py", name: "Failed", type: "bank" })
      .returning();
    if (institution === undefined) throw new Error("institution");
    await addYearlyDeposit(context, await openAccount(context, "Failed", institution.id), "Frozen");
    await addYearlyDeposit(context, await openAccount(context, "Home", null), "Healthy");
    const [status] = await connection.db
      .insert(institutionStatusEvents)
      .values({
        tenantId,
        institutionId: institution.id,
        status: "in_resolution",
        effectiveDate: "2026-12-01",
      })
      .returning();
    if (status === undefined) throw new Error("status");
    await connection.db.insert(resolutionEvents).values({ tenantId, statusEventId: status.id });

    const { currencies, leftOut } = await getRolloverStart(context, dependencies(AS_OF));
    expect(leftOut).toEqual(["Frozen"]);
    expect(currencies.map(({ months }) => months[0]?.held)).toEqual(["110000000"]);
  });
});

describe("recent inflation", () => {
  it("compares the last month published with the same one a year before", async () => {
    const recent = await findRecentInflation(PYG, AS_OF);
    const index = await loadPriceIndex(PYG);
    const [base, last] = [index?.months.at(-13), index?.months.at(-1)];
    if (recent === undefined || base === undefined || last === undefined) throw new Error("no figures");
    expect(recent.lastMonth).toBe(last.month);
    expect(recent.rate.plus(1).times(base.value).toFixed(6)).toBe(last.value.toFixed(6));
  });

  it("isn't mentioned when the figures are old or there are none", async () => {
    expect(await findRecentInflation(PYG, isoDate("2030-01-01"))).toBeUndefined();
    const eur = parseCurrencyCode("EUR");
    if (!eur.ok) throw new Error("EUR");
    expect(await findRecentInflation(eur.value, AS_OF)).toBeUndefined();
  });
});
