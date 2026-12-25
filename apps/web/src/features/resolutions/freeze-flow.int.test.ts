// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  findBusinessDayCalendar,
  institutions,
  tenants,
  users,
  type CalendarReference,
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
import { createAlertRepository } from "../alerts/alert-repository";
import { refreshAlerts } from "../alerts/alert-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { syncPositionCashflows } from "../fixed-income/cashflow-service";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { addDepositInputSchema } from "../fixed-income/deposit-schemas";
import { addDeposit } from "../fixed-income/deposit-service";
import { createReturnsRepository } from "../fixed-income/returns-repository";
import { calculateReturnsByCurrency } from "../fixed-income/returns-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { getHouseholdExposure } from "../insurance-coverage/exposure-service";
import { getNetWorth } from "../net-worth/net-worth-service";
import { createResolutionRepository } from "./resolution-repository";
import { markInstitutionStatusInputSchema } from "./resolution-schemas";
import { markInstitutionStatus, retractInstitutionStatus } from "./resolution-service";

/* Expected amounts come from ADR-0028 §8: the cap in Paraguay is ₲228,300,000. */

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}
const AS_OF = isoDate("2026-11-20");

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

const pyg = parseCurrencyCode("PYG");
if (!pyg.ok) throw new Error("PYG");
const PYG = pyg.value;
const usd = parseCurrencyCode("USD");
if (!usd.ok) throw new Error("USD");
const USD = usd.value;
const loadCalendar = (reference: CalendarReference) => findBusinessDayCalendar(connection.db, reference);

async function openAccount(context: TenantContext, institutionId: string): Promise<string> {
  const account = await createAccount(
    context,
    { name: "Bank", kind: "bank", institutionId },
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
): Promise<void> {
  const added = await addBalance(
    context,
    addBalanceInputSchema.parse({
      accountId,
      instrumentType,
      name: instrumentType,
      currency,
      asOfDate: "2026-10-30",
      principalAmount,
    }),
    {
      accounts: createAccountRepository(connection.db),
      balances: createBalanceRepository(connection.db),
    },
  );
  if (!added.ok) throw new Error(added.error.code);
}

async function markFailure(
  context: TenantContext,
  institutionId: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const marked = await markInstitutionStatus(
    context,
    markInstitutionStatusInputSchema.parse({
      institutionId,
      status: "in_resolution",
      effectiveDate: "2026-11-03",
      ...extra,
    }),
    {
      institutions: createInstitutionRepository(connection.db),
      resolutions: createResolutionRepository(connection.db),
      asOf: AS_OF,
    },
  );
  if (!marked.ok) throw new Error(marked.error.code);
  return marked.value.eventId;
}

/** Net worth, exposure's net worth (they must agree) and what each failed institution's money became. */
async function summarize(context: TenantContext, asOf = AS_OF) {
  const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, asOf));
  if (!coverage.ok) throw new Error(coverage.error.code);
  const dependencies = { baseCurrency: PYG, fxRates: createFxRateRepository(connection.db) };
  const netWorth = await getNetWorth(context, coverage.value, dependencies);
  const exposure = await getHouseholdExposure(context, coverage.value, dependencies);
  if (!netWorth.ok || !exposure.ok) return { error: "missing_fx_rate" };
  expect(exposure.value.netWorth.amount.equals(netWorth.value.total.amount)).toBe(true);
  const plain = (amounts: readonly { amount: { toFixed(): string } }[]) =>
    amounts.map(({ amount }) => amount.toFixed());
  return {
    netWorth: netWorth.value.total.amount.toFixed(),
    failed: netWorth.value.frozen.map(({ isComplete, insured, netted, toClaim }) => ({
      isComplete,
      insured: plain(insured),
      netted: plain(netted),
      toClaim: plain(toClaim),
    })),
  };
}

describe("a frozen institution (ADR-0028 §3)", () => {
  it("counts only what's insured, nets the debt, and goes back to normal when undone", async () => {
    const ana = await createHousehold("Ana");
    const beto = await createHousehold("Beto");
    const bank = await findInstitutionId("citibank");
    for (const person of [ana, beto]) {
      const account = await openAccount(person, bank);
      await add(person, account, "time_deposit", "300000000");
      await add(person, account, "liability", "50000000");
    }
    const before = { netWorth: "250000000", failed: [] };
    expect(await summarize(ana)).toEqual(before);

    const eventId = await markFailure(ana, bank);
    expect(await summarize(ana)).toEqual({
      netWorth: "228300000",
      failed: [{ isComplete: true, insured: ["228300000"], netted: ["50000000"], toClaim: ["21700000"] }],
    });
    // Not before it happened, and never for another household.
    expect(await summarize(ana, isoDate("2026-11-02"))).toEqual(before);
    expect(await summarize(beto)).toEqual(before);

    const undone = await retractInstitutionStatus(ana, eventId, createResolutionRepository(connection.db));
    expect(undone.ok).toBe(true);
    expect(await summarize(ana)).toEqual(before);
  });

  it("pays dollars at the authority's rate, and keeps the full value while there's no rate", async () => {
    const caro = await createHousehold("Caro");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(caro, bank);
    await add(caro, account, "savings_account", "20000", "USD");
    await add(caro, account, "savings_account", "10000000");
    const eventId = await markFailure(caro, bank);
    expect(await summarize(caro)).toEqual({ error: "missing_fx_rate" });
    // The household's own rate is from after the failure, so it converts net worth but not the coverage.
    await createFxRateRepository(connection.db).setManualRate(caro.tenantId, {
      base: USD,
      quote: PYG,
      rateDate: isoDate("2026-11-10"),
      rate: "7000",
    });
    expect(await summarize(caro)).toEqual({
      netWorth: "150000000",
      failed: [{ isComplete: false, insured: [], netted: [], toClaim: [] }],
    });

    await retractInstitutionStatus(caro, eventId, createResolutionRepository(connection.db));
    await markFailure(caro, bank, { exchangeRates: [{ base: "USD", quote: "PYG", rate: "7300" }] });
    expect(await summarize(caro)).toEqual({
      netWorth: "156000000",
      failed: [{ isComplete: true, insured: ["156000000"], netted: [], toClaim: [] }],
    });
  });

  it("leaves a fund alone, and turns the bank's own subordinated bonds into a claim", async () => {
    const dora = await createHousehold("Dora");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(dora, bank);
    await add(dora, account, "investment_fund", "80000000");
    await add(dora, account, "bank_subordinated_bond", "20000000");
    await markFailure(dora, bank);
    expect(await summarize(dora)).toEqual({
      netWorth: "80000000",
      failed: [{ isComplete: true, insured: [], netted: [], toClaim: ["20000000"] }],
    });
  });

  it("stops interest, still owes the unpaid coupon, and pauses later payments without alerts", async () => {
    const eva = await createHousehold("Eva");
    const bank = await findInstitutionId("citibank");
    const accountId = await openAccount(eva, bank);
    const cashflows = createCashflowRepository(connection.db);
    const added = await addDeposit(
      eva,
      addDepositInputSchema.parse({
        accountId,
        instrumentType: "time_deposit",
        name: "Quarterly",
        currency: "PYG",
        principalAmount: "100000000",
        annualRatePercent: "9.5",
        startDate: "2026-04-15",
        maturityDate: "2027-04-15",
        couponFrequency: "quarterly",
        dayCount: "act_365_fixed",
        compounding: "simple",
        businessDayConvention: "none",
        earlyRedemption: { type: "not_allowed" },
      }),
      {
        accounts: createAccountRepository(connection.db),
        deposits: createDepositRepository(connection.db),
        cashflows,
        loadCalendar,
        asOf: AS_OF,
      },
    );
    if (!added.ok) throw new Error(added.error.code);
    // 100,000,000 × 9.5% × days since the start, with both past coupons unpaid.
    const valueAfter = (days: number) => Math.round((100_000_000 * 0.095 * days) / 365) + 100_000_000;
    const netWorthOn = async (date: string) => Number((await summarize(eva, isoDate(date))).netWorth);
    expect(await netWorthOn("2026-11-20")).toBeCloseTo(valueAfter(219), -1);

    await markFailure(eva, bank);
    const later = isoDate("2027-03-01");
    expect(await netWorthOn("2026-11-20")).toBeCloseTo(valueAfter(202), -1);
    expect(await netWorthOn("2027-03-01")).toBeCloseTo(valueAfter(202), -1);

    await syncPositionCashflows(
      { tenantId: eva.tenantId, positionId: added.value.positionId, asOf: later },
      { cashflows, loadCalendar },
    );
    const alerts = createAlertRepository(connection.db);
    await refreshAlerts(eva, {
      ...createCoverageDependencies(connection.db, later),
      alerts,
      baseCurrency: PYG,
    });
    // The coupons of July and October were due before the failure; January's came after.
    const open = await alerts.listAlerts(eva.tenantId, { isResolved: false, limit: 20 });
    expect(open.filter(({ rule }) => rule === "missed_payment")).toHaveLength(2);
    expect(open.map(({ rule }) => rule)).not.toContain("over_cap");

    const frozen = await createResolutionRepository(connection.db).listFrozenPositions(eva.tenantId, later);
    const [returns] = await calculateReturnsByCurrency(
      { tenantId: eva.tenantId, asOf: later },
      { returns: createReturnsRepository(connection.db), loadCalendar, frozen },
    );
    expect(returns?.value.amount.toNumber()).toBeCloseTo(valueAfter(202), -1);
  });
});
