// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import { createDatabaseConnection, tenants, users, type DatabaseConnection } from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createInvestmentRepository } from "../investments/investment-repository";
import {
  addInvestmentInputSchema,
  recordInvestmentEntryInputSchema,
} from "../investments/investment-schemas";
import { addInvestment, recordInvestmentEntry, setPrice } from "../investments/investment-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { getNetWorthHistory, listMonthEnds } from "./net-worth-history-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

const d = (value: string): IsoDate => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const c = (value: string) => {
  const parsed = parseCurrencyCode(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const asOf = d("2026-12-26");

const dependencies = () => ({
  ...createCoverageDependencies(connection.db, asOf),
  accounts: createAccountRepository(connection.db),
  institutions: createInstitutionRepository(connection.db),
  investments: createInvestmentRepository(connection.db),
  resolutions: createResolutionRepository(connection.db),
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
  const account = await createAccount(context, { name: "Home", kind: "other" }, dependencies());
  if (!account.ok) throw new Error(account.error.code);
  return account.value.accountId;
}

async function addCash(context: TenantContext, amount: string, asOfDate: string, currency = "PYG") {
  const input = addBalanceInputSchema.parse({
    accountId: await addAccount(context),
    instrumentType: "cash",
    name: `Cash ${currency}`,
    currency,
    asOfDate,
    principalAmount: amount,
  });
  const added = await addBalance(context, input, dependencies());
  if (!added.ok) throw new Error(added.error.code);
  return added.value.positionId;
}

const recordBalance = (context: TenantContext, positionId: string, date: string, amount: string) =>
  dependencies().balances.recordSnapshot(context.tenantId, positionId, {
    asOfDate: d(date),
    principalAmount: amount,
    accruedInterestAmount: null,
    overdueAmount: null,
  });

const setRate = (context: TenantContext, date: string, rate: string) =>
  createFxRateRepository(connection.db).setManualRate(context.tenantId, {
    base: c("USD"),
    quote: c("PYG"),
    rateDate: d(date),
    rate,
  });

const history = async (context: TenantContext, months = 12) =>
  getNetWorthHistory(context, { ...dependencies(), baseCurrency: c("PYG"), months });

const totals = async (context: TenantContext) =>
  (await history(context)).map(({ date, total }) => [date, total?.amount.toString()]);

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

describe("listMonthEnds", () => {
  it("goes from the first month end with something to today, leap years included", () => {
    expect(listMonthEnds(d("2024-01-31"), d("2024-04-10"), 13)).toEqual([
      "2024-01-31",
      "2024-02-29",
      "2024-03-31",
      "2024-04-10",
    ]);
    expect(listMonthEnds(d("2026-12-01"), asOf, 13)).toEqual([asOf]);
    expect(listMonthEnds(d("2000-01-01"), asOf, 3)).toEqual(["2026-10-31", "2026-11-30", asOf]);
  });

  it("doesn't repeat today when it's a month end", () => {
    expect(listMonthEnds(d("2026-10-05"), d("2026-11-30"), 13)).toEqual(["2026-10-31", "2026-11-30"]);
  });
});

describe("net worth over time", () => {
  it("is empty without products, and private to each household", async () => {
    const ana = await createHousehold("Ana");
    await addCash(ana, "1000", "2026-11-10");
    expect(await history(await createHousehold("Eva"))).toEqual([]);
  });

  it("uses each balance from its date on, debts included", async () => {
    const ana = await createHousehold("Ana");
    const positionId = await addCash(ana, "1000", "2026-09-10");
    await recordBalance(ana, positionId, "2026-10-31", "1500");
    await recordBalance(ana, positionId, "2026-12-01", "900");
    await addCash(ana, "50", "2026-11-05");
    expect(await totals(ana)).toEqual([
      ["2026-09-30", "1000"],
      ["2026-10-31", "1500"],
      ["2026-11-30", "1550"],
      ["2026-12-26", "950"],
    ]);
  });

  it("converts with each date's rate, and says which one is missing or old", async () => {
    const ana = await createHousehold("Ana");
    await addCash(ana, "10", "2026-08-10", "USD");
    await setRate(ana, "2026-09-15", "7000");
    await setRate(ana, "2026-12-20", "6200");
    const points = await history(ana);
    expect(
      points.map(({ date, total, missingCurrencies, hasOldRate }) => [
        date,
        total?.amount.toString(),
        missingCurrencies,
        hasOldRate,
      ]),
    ).toEqual([
      ["2026-08-31", undefined, ["USD"], false],
      ["2026-09-30", "70000", [], false],
      ["2026-10-31", "70000", [], true],
      ["2026-11-30", "70000", [], true],
      ["2026-12-26", "62000", [], false],
    ]);
  });

  it("values units with the price and the units of each date", async () => {
    const ana = await createHousehold("Ana");
    const input = addInvestmentInputSchema.parse({
      accountId: await addAccount(ana),
      instrumentType: "investment_fund",
      name: "Fund",
      currency: "PYG",
      date: "2026-08-10",
      quantity: "10",
      cost: "1000",
    });
    const added = await addInvestment(ana, input, dependencies());
    if (!added.ok) throw new Error(added.error.code);
    const { positionId } = added.value;
    await setPrice(ana, { positionId, date: "2026-09-20", price: "100" }, dependencies());
    await setPrice(ana, { positionId, date: "2026-11-20", price: "120" }, dependencies());
    const sale = recordInvestmentEntryInputSchema.parse({
      positionId,
      type: "sell",
      date: "2026-12-10",
      quantity: "4",
      amount: "480",
    });
    expect((await recordInvestmentEntry(ana, sale, dependencies())).ok).toBe(true);
    const points = await history(ana);
    expect(
      points.map(({ date, total, missingValues }) => [date, total?.amount.toString(), missingValues]),
    ).toEqual([
      ["2026-08-31", "0", ["Fund"]],
      ["2026-09-30", "1000", []],
      ["2026-10-31", "1000", []],
      ["2026-11-30", "1200", []],
      ["2026-12-26", "720", []],
    ]);
  });
});
