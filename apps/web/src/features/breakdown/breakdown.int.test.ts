// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  activities,
  createDatabaseConnection,
  expectedCashflows,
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
import { createOwnerRepository } from "../accounts/owner-repository";
import { addAccountOwner } from "../accounts/owner-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createCalendarRepository } from "../fixed-income/calendar-repository";
import { createIncomeRepository } from "../income/income-repository";
import { getIncome } from "../income/income-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageRepository } from "../insurance-coverage/coverage-repository";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createInvestmentRepository } from "../investments/investment-repository";
import { addInvestmentInputSchema } from "../investments/investment-schemas";
import { addInvestment } from "../investments/investment-service";
import { createOwnCoverageRepository } from "../own-coverage/own-coverage-repository";
import { ownCoverageInputSchema } from "../own-coverage/own-coverage-schemas";
import { addOwnCoverage } from "../own-coverage/own-coverage-service";
import { createProductRepository } from "../products/product-repository";
import { setProductCountryInputSchema } from "../products/product-schemas";
import { setProductCountry } from "../products/product-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { type BreakdownDimension } from "./breakdown-dimension";
import { getBreakdown } from "./breakdown-service";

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

async function findInstitutionId(packKey: string): Promise<string> {
  const [row] = await connection.db.select().from(institutions).where(eq(institutions.packKey, packKey));
  if (row === undefined) throw new Error(packKey);
  return row.id;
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

async function add(
  context: TenantContext,
  accountId: string,
  instrumentType: string,
  principalAmount: string,
  currency = "PYG",
): Promise<string> {
  const added = await addBalance(
    context,
    addBalanceInputSchema.parse({
      accountId,
      instrumentType,
      name: instrumentType,
      currency,
      asOfDate: "2026-12-01",
      principalAmount,
    }),
    {
      accounts: createAccountRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
      balances: createBalanceRepository(connection.db),
    },
  );
  if (!added.ok) throw new Error(added.error.code);
  return added.value.positionId;
}

const pyg = parseCurrencyCode("PYG");
if (!pyg.ok) throw new Error("PYG");
const PYG = pyg.value;

/** `[part, amount]` for each part, rounded. */
async function divide(context: TenantContext, dimension: BreakdownDimension) {
  const dependencies = createCoverageDependencies(connection.db, AS_OF);
  const coverage = await getHouseholdCoverage(context, dependencies);
  if (!coverage.ok) throw new Error(coverage.error.code);
  const breakdown = await getBreakdown(context, coverage.value, dimension, {
    baseCurrency: PYG,
    fxRates: dependencies.fxRates,
  });
  if (!breakdown.ok) throw new Error(breakdown.error.code);
  const { institutionNames, parts } = breakdown.value;
  return parts.map(({ key, total }) => [institutionNames.get(key) ?? key, total.amount.toFixed(0)]);
}

const setCountry = (context: TenantContext, positionId: string, countryCode: string | null) =>
  setProductCountry(
    context,
    setProductCountryInputSchema.parse({ positionId, countryCode }),
    createProductRepository(connection.db),
  );

describe("how what's owned is divided (ADR-0037 §5)", () => {
  it("by type, institution, country and insurance, with debts apart", async () => {
    const ana = await createHousehold("Ana");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(ana, "Bank", bank);
    await add(ana, account, "time_deposit", "300000000");
    await add(ana, account, "liability", "50000000");
    const cash = await openAccount(ana, "Home", null);
    await add(ana, cash, "cash", "1000000");
    const shares = await addInvestment(
      ana,
      addInvestmentInputSchema.parse({
        accountId: account,
        instrumentType: "etf",
        name: "World fund",
        currency: "PYG",
        date: "2026-12-01",
        quantity: "10",
        price: "200000",
      }),
      {
        accounts: createAccountRepository(connection.db),
        investments: createInvestmentRepository(connection.db),
        asOf: AS_OF,
      },
    );
    if (!shares.ok) throw new Error(shares.error.code);
    const [institution] = await connection.db.select().from(institutions).where(eq(institutions.id, bank));

    expect(await divide(ana, "type")).toEqual([
      ["time_deposit", "300000000"],
      ["etf", "2000000"],
      ["cash", "1000000"],
    ]);
    expect(await divide(ana, "currency")).toEqual([["PYG", "303000000"]]);
    expect(await divide(ana, "institution")).toEqual([
      [institution?.name, "302000000"],
      ["no_institution", "1000000"],
    ]);
    // The fund is kept at the bank, but it isn't from the bank's country.
    expect(await divide(ana, "country")).toEqual([
      ["PY", "300000000"],
      ["no_country", "3000000"],
    ]);
    // The cap is 228,300,000 and the debt is paid off first. The fund and the cash have no insurance.
    expect(await divide(ana, "coverage")).toEqual([
      ["covered", "228300000"],
      ["netted", "50000000"],
      ["uncovered", "24700000"],
    ]);

    const { positionId } = shares.value;
    const bruno = await createHousehold("Bruno");
    expect((await setCountry(bruno, positionId, "US")).ok).toBe(false);
    expect((await setCountry(ana, positionId, "US")).ok).toBe(true);
    expect(await divide(ana, "country")).toEqual([
      ["PY", "300000000"],
      ["US", "2000000"],
      ["no_country", "1000000"],
    ]);
    expect((await setCountry(ana, positionId, null)).ok).toBe(true);
    expect((await divide(ana, "country")).length).toBe(2);
    expect(setProductCountryInputSchema.safeParse({ positionId, countryCode: "ZZ" }).success).toBe(false);
  });

  it("shows apart what the household's own coverage takes", async () => {
    const ana = await createHousehold("Ana");
    const account = await openAccount(ana, "Bank", await findInstitutionId("citibank"));
    await add(ana, account, "savings_account", "300000000");
    const added = await addOwnCoverage(
      ana,
      ownCoverageInputSchema.parse({
        name: "Private policy",
        currency: "PYG",
        limit: "50000000",
        coveredPercent: "100",
        scope: "per_person_per_institution",
        coversInterest: true,
        instrumentTypes: ["savings_account"],
        effectiveFrom: "2026-01-01",
        institutionIds: [],
        accountIds: [account],
      }),
      {
        ownCoverages: createOwnCoverageRepository(connection.db),
        coverage: createCoverageRepository(connection.db),
      },
    );
    if (!added.ok) throw new Error(added.error.code);
    expect(await divide(ana, "coverage")).toEqual([
      ["covered", "228300000"],
      ["own_covered", "50000000"],
      ["uncovered", "21700000"],
    ]);
  });
});

describe("income", () => {
  it("counts the household's part of what was received, not undone, and of what's expected", async () => {
    const ana = await createHousehold("Ana");
    const account = await openAccount(ana, "Bank", await findInstitutionId("citibank"));
    const positionId = await add(ana, account, "time_deposit", "100");
    const entry = {
      tenantId: ana.tenantId,
      accountId: account,
      positionId,
      currency: "PYG",
      createdBy: ana.userId,
    };
    const [undone] = await connection.db
      .insert(activities)
      .values([
        { ...entry, type: "interest", activityDate: "2026-11-05", amount: "7000" },
        { ...entry, type: "interest", activityDate: "2026-10-05", amount: "1000" },
        { ...entry, type: "tax_withholding", activityDate: "2026-10-05", amount: "100" },
        { ...entry, type: "dividend", activityDate: "2025-10-05", amount: "600" },
      ])
      .returning();
    await connection.db.insert(activities).values({
      ...entry,
      type: "interest",
      activityDate: "2026-11-06",
      amount: "7000",
      reversesActivityId: undone?.id,
    });
    const expected = {
      tenantId: ana.tenantId,
      positionId,
      currency: "PYG",
      status: "expected",
      termsHash: "test",
    };
    await connection.db.insert(expectedCashflows).values([
      { ...expected, kind: "coupon", unadjustedDate: "2027-02-01", dueDate: "2027-02-01", amount: "800" },
      { ...expected, kind: "principal", unadjustedDate: "2027-02-01", dueDate: "2027-02-01", amount: "9000" },
    ]);
    const owners = createOwnerRepository(connection.db);
    const incomeOf = async (context: TenantContext) =>
      (
        await getIncome(context, {
          income: createIncomeRepository(connection.db),
          calendar: createCalendarRepository(connection.db),
          owners,
          resolutions: createResolutionRepository(connection.db),
          asOf: AS_OF,
        })
      ).map(({ recent, upcoming, years }) => ({
        recent: recent.amount.toString(),
        upcoming: upcoming.amount.toString(),
        years: years.map(({ year, total }) => [year, total.amount.toString()]),
      }));
    expect(await incomeOf(ana)).toEqual([
      {
        recent: "1000",
        upcoming: "800",
        years: [
          ["2026", "1000"],
          ["2025", "600"],
        ],
      },
    ]);

    // Half of it belongs to someone outside the household.
    const shared = await addAccountOwner(
      ana,
      { kind: "external", accountId: account, name: "Sofía" },
      owners,
    );
    if (!shared.ok) throw new Error(shared.error.code);
    expect((await incomeOf(ana)).map(({ recent, upcoming }) => [recent, upcoming])).toEqual([["500", "400"]]);
    expect(await incomeOf(await createHousehold("Bruno"))).toEqual([]);
  });
});
