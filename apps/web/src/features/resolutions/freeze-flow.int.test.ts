// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  activities,
  createDatabaseConnection,
  findBusinessDayCalendar,
  institutions,
  instruments,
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
import { createOwnerRepository } from "../accounts/owner-repository";
import { createAlertRepository } from "../alerts/alert-repository";
import { refreshAlerts } from "../alerts/alert-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance, recordBalance } from "../balances/balance-service";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { syncPositionCashflows } from "../fixed-income/cashflow-service";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { addDepositInputSchema } from "../fixed-income/deposit-schemas";
import { addDeposit } from "../fixed-income/deposit-service";
import { createReceiptRepository } from "../fixed-income/receipt-repository";
import { recordPaymentReceived } from "../fixed-income/receipt-service";
import { createReturnsRepository } from "../fixed-income/returns-repository";
import { calculateReturnsByCurrency } from "../fixed-income/returns-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageRepository } from "../insurance-coverage/coverage-repository";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { getHouseholdExposure } from "../insurance-coverage/exposure-service";
import { getNetWorth } from "../net-worth/net-worth-service";
import { createResolutionRepository } from "./resolution-repository";
import {
  markInstitutionStatusInputSchema,
  settleInstitutionInputSchema,
  type SettleInstitutionInput,
} from "./resolution-schemas";
import { markInstitutionStatus, retractInstitutionStatus } from "./resolution-service";
import { createSettlementRepository } from "./settlement-repository";
import {
  getSettlementProposal,
  listSettlementSummaries,
  settleInstitution,
  undoSettlement,
} from "./settlement-service";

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

const settlements = () => createSettlementRepository(connection.db);
const settlementDependencies = (asOf = AS_OF) => ({
  ...createCoverageDependencies(connection.db, asOf),
  settlements: settlements(),
  getLabels: (institution: string) => ({
    accountName: `${institution} (failed)`,
    insuredClaim: "Insured",
    uncoveredClaim: "Uncovered",
  }),
});

/** The proposal as the form sends it back, with the amounts the person changed. */
async function propose(
  context: TenantContext,
  institutionId: string,
  changes: { readonly insured?: string; readonly netted?: string; readonly claim?: string } = {},
): Promise<SettleInstitutionInput> {
  const dependencies = settlementDependencies();
  const coverage = await getHouseholdCoverage(context, dependencies);
  if (!coverage.ok) throw new Error(coverage.error.code);
  const proposal = await getSettlementProposal(context, coverage.value, institutionId, dependencies);
  if (!proposal.ok) throw new Error(proposal.error.code);
  return settleInstitutionInputSchema.parse({
    institutionId,
    positionIds: proposal.value.positionIds,
    shares: proposal.value.shares.map(({ householdMemberId, currency, insured, netted, claim }) => ({
      householdMemberId,
      currency,
      insured: insured.amount.toFixed(),
      netted: netted.amount.toFixed(),
      claim: claim.amount.toFixed(),
      ...changes,
    })),
  });
}

/** `undefined` when it settled, or the error code. */
async function settle(context: TenantContext, input: SettleInstitutionInput): Promise<string | undefined> {
  const settled = await settleInstitution(context, input, settlementDependencies());
  return settled.ok ? undefined : settled.error.code;
}

async function undoOnlySettlement(context: TenantContext): Promise<string | undefined> {
  const [settlement] = await settlements().listSettlements(context.tenantId);
  if (settlement === undefined) throw new Error("not settled");
  const undone = await undoSettlement(context, settlement.settlementId, settlements());
  return undone.ok ? undefined : undone.error.code;
}

/** Open products as `type currency balance`, sorted. */
async function listOpen(context: TenantContext): Promise<string[]> {
  const rows = await createBalanceRepository(connection.db).listPositionsWithLatestBalance(context.tenantId);
  return rows
    .map(({ instrument, latest }) =>
      [instrument.instrumentType, instrument.currency, Number(latest?.principalAmount)].join(" "),
    )
    .sort();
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

    const frozen = await createResolutionRepository(connection.db).listStoppedPositions(eva.tenantId, later);
    const [returns] = await calculateReturnsByCurrency(
      { tenantId: eva.tenantId, asOf: later },
      { returns: createReturnsRepository(connection.db), loadCalendar, frozen },
    );
    expect(returns?.value.amount.toNumber()).toBeCloseTo(valueAfter(202), -1);

    // Settling changes neither net worth nor returns, and the unpaid coupons stop being late.
    expect(await settle(eva, await propose(eva, bank))).toBeUndefined();
    expect(await netWorthOn("2027-03-01")).toBeCloseTo(valueAfter(202), -1);
    const resolutions = createResolutionRepository(connection.db);
    const [settledReturns] = await calculateReturnsByCurrency(
      { tenantId: eva.tenantId, asOf: later },
      {
        returns: createReturnsRepository(connection.db),
        loadCalendar,
        frozen: await resolutions.listStoppedPositions(eva.tenantId, later),
      },
    );
    expect(settledReturns).toEqual(returns);
    await refreshAlerts(eva, {
      ...createCoverageDependencies(connection.db, later),
      alerts,
      baseCurrency: PYG,
    });
    const afterSettling = await alerts.listAlerts(eva.tenantId, { isResolved: false, limit: 20 });
    expect(afterSettling.map(({ rule }) => rule)).not.toContain("missed_payment");

    // Its payments are final until the settlement is undone.
    const [coupon] = await cashflows.listExpectedCashflows(eva.tenantId, added.value.positionId);
    const receive = async () => {
      const received = await recordPaymentReceived(
        eva,
        { cashflowId: coupon?.id ?? "", receivedOn: "2026-07-15", amount: "2368493" },
        { receipts: createReceiptRepository(connection.db), cashflows, loadCalendar, asOf: later },
      );
      return received.ok ? undefined : received.error.code;
    };
    expect(await receive()).toBe("already_settled");
    expect(await undoOnlySettlement(eva)).toBeUndefined();
    expect(await receive()).toBeUndefined();
  });
});

describe("settling a failure (ADR-0028 §4)", () => {
  it("closes the products, clears the debt and opens the claims, without changing net worth", async () => {
    const ana = await createHousehold("Ana");
    const beto = await createHousehold("Beto");
    const bank = await findInstitutionId("citibank");
    for (const person of [ana, beto]) {
      const account = await openAccount(person, bank);
      await add(person, account, "time_deposit", "300000000");
      await add(person, account, "liability", "50000000");
    }
    await markFailure(ana, bank);
    const frozen = await summarize(ana);
    const input = await propose(ana, bank);
    expect(input.shares).toMatchObject([{ insured: "228300000", netted: "50000000", claim: "21700000" }]);
    expect(await settle(beto, input)).toBe("nothing_to_settle");
    expect(await settle(ana, input)).toBeUndefined();
    expect(await settle(ana, input)).toBe("already_settled");

    expect(await summarize(ana)).toEqual({ netWorth: "228300000", failed: [] });
    expect(await listOpen(ana)).toEqual(["claim PYG 0", "claim PYG 228300000"]);
    expect(await listOpen(beto)).toEqual(["liability PYG 50000000", "time_deposit PYG 300000000"]);
    const [settlement] = await settlements().listSettlements(ana.tenantId);
    expect(settlement).toMatchObject({ resolutionDate: "2026-11-03", institutionId: bank });
    expect(settlement?.closed.map(({ name }) => name)).toEqual(["liability", "time_deposit"]);
    expect(await settlements().listSettlements(beto.tenantId)).toEqual([]);

    // Claims aren't edited by hand, and another household can't undo the settlement.
    const [claim] = await createBalanceRepository(connection.db).listPositionsWithLatestBalance(ana.tenantId);
    const edited = await recordBalance(
      ana,
      { positionId: claim?.positionId ?? "", asOfDate: "2026-11-10", principalAmount: "1" },
      createBalanceRepository(connection.db),
    );
    expect(edited.ok).toBe(false);
    const foreign = await undoSettlement(beto, settlement?.settlementId ?? "", settlements());
    expect(foreign.ok).toBe(false);

    expect(await undoOnlySettlement(ana)).toBeUndefined();
    expect(await summarize(ana)).toEqual(frozen);
    expect(await listOpen(ana)).toEqual(["liability PYG 50000000", "time_deposit PYG 300000000"]);
    expect(await createAccountRepository(connection.db).listAccounts(ana.tenantId)).toHaveLength(1);
    // And it can be settled again.
    expect(await settle(ana, input)).toBeUndefined();
  });

  it("uses the figures the household corrected, and leaves the rest of the debt", async () => {
    const caro = await createHousehold("Caro");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(caro, bank);
    await add(caro, account, "time_deposit", "300000000");
    await add(caro, account, "liability", "5000", "USD");
    await markFailure(caro, bank, { exchangeRates: [{ base: "USD", quote: "PYG", rate: "7300" }] });
    expect((await propose(caro, bank)).shares).toMatchObject([
      { insured: "228300000", netted: "36500000", claim: "35200000" },
    ]);
    expect(await settle(caro, await propose(caro, bank, { netted: "36500001" }))).toBe(
      "netted_exceeds_debts",
    );
    const corrected = await propose(caro, bank, {
      insured: "200000000",
      netted: "7300000",
      claim: "92700000",
    });
    expect(await settle(caro, corrected)).toBeUndefined();
    // 7,300,000 pays 1,000 of the 5,000 dollars; what's left is an ordinary debt, no longer frozen.
    expect(await listOpen(caro)).toEqual(["claim PYG 0", "claim PYG 200000000", "liability USD 4000"]);
    const resolutions = createResolutionRepository(connection.db);
    expect((await resolutions.listFrozenPositions(caro.tenantId, AS_OF)).size).toBe(0);
  });

  it("gives each person in the household their own claims, and none to someone outside it", async () => {
    const dana = await createHousehold("Dana");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(dana, bank);
    await add(dana, account, "time_deposit", "900000000");
    await add(dana, account, "liability", "30000000");
    const owners = createOwnerRepository(connection.db);
    await owners.addOwner(dana.tenantId, account, { kind: "new_member", name: "Elio" });
    await owners.addOwner(dana.tenantId, account, { kind: "external", name: "Sofía" });
    await markFailure(dana, bank);
    const frozen = await summarize(dana);
    const input = await propose(dana, bank);
    // Each third: 300M, less 10M of debt, of which 228.3M is insured.
    const each = { insured: "228300000", netted: "10000000", claim: "61700000" };
    expect(input.shares).toMatchObject([each, each]);
    expect(await settle(dana, input)).toBeUndefined();
    expect((await summarize(dana)).netWorth).toBe(frozen.netWorth);
    const own = (await owners.listAccountOwners(dana.tenantId)).filter(
      ({ accountId }) => accountId !== account,
    );
    expect(own.map(({ name }) => name).sort()).toEqual(["Dana", "Elio"]);
    expect(await undoOnlySettlement(dana)).toBeUndefined();
    expect(await summarize(dana)).toEqual(frozen);
  });

  it("claims the bank's bonds kept at a broker in full, apart from the insured deposits", async () => {
    const fede = await createHousehold("Fede");
    const own = { origin: "user", tenantId: fede.tenantId, jurisdictionCode: "us" };
    const [bank, broker] = await connection.db
      .insert(institutions)
      .values([
        { ...own, name: "First Bank", type: "bank" },
        { ...own, name: "First Broker", type: "broker" },
      ])
      .returning();
    if (bank === undefined || broker === undefined) throw new Error("insert failed");
    await add(fede, await openAccount(fede, broker.id), "bank_senior_bond", "1000", "USD");
    await connection.db
      .update(instruments)
      .set({ issuerInstitutionId: bank.id })
      .where(eq(instruments.tenantId, fede.tenantId));
    const savings = await openAccount(fede, bank.id);
    await createCoverageRepository(connection.db).updateOwnershipCategory(
      fede.tenantId,
      savings,
      "single_accounts",
    );
    await add(fede, savings, "savings_account", "5000", "USD");
    await markFailure(fede, bank.id);
    const input = await propose(fede, bank.id);
    expect(input.shares).toMatchObject([{ currency: "USD", insured: "5000", netted: "0", claim: "1000" }]);
    expect(input.positionIds).toHaveLength(2);
    expect(await settle(fede, input)).toBeUndefined();
    expect(await listOpen(fede)).toEqual(["claim USD 0", "claim USD 5000"]);
  });

  it("notices products added meanwhile, a failure that no longer counts, and payments already recorded", async () => {
    const gabi = await createHousehold("Gabi");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(gabi, bank);
    await add(gabi, account, "savings_account", "10000000");
    const eventId = await markFailure(gabi, bank);
    const seen = await propose(gabi, bank);
    await add(gabi, account, "checking_account", "5000000");
    expect(await settle(gabi, seen)).toBe("settlement_outdated");
    expect(await settle(gabi, await propose(gabi, bank))).toBeUndefined();

    const summaries = () =>
      listSettlementSummaries(gabi, { ...settlementDependencies(), settlements: settlements() });
    expect(await summaries()).toMatchObject([{ isFailureInForce: true }]);
    await retractInstitutionStatus(gabi, eventId, createResolutionRepository(connection.db));
    expect(await summaries()).toMatchObject([{ isFailureInForce: false }]);
    expect(await summarize(gabi)).toEqual({ netWorth: "15000000", failed: [] });

    const [claim] = await createBalanceRepository(connection.db).listPositionsWithLatestBalance(
      gabi.tenantId,
    );
    if (claim === undefined) throw new Error("no claim");
    const payout = {
      tenantId: gabi.tenantId,
      accountId: claim.accountId,
      positionId: claim.positionId,
      type: "insurance_payout",
      activityDate: "2026-11-10",
      amount: "1000000",
      currency: "PYG",
    };
    const [paid] = await connection.db.insert(activities).values(payout).returning();
    expect(await undoOnlySettlement(gabi)).toBe("settlement_has_payments");
    await connection.db.insert(activities).values({ ...payout, reversesActivityId: paid?.id });
    expect(await undoOnlySettlement(gabi)).toBeUndefined();
    expect(await listOpen(gabi)).toEqual(["checking_account PYG 5000000", "savings_account PYG 10000000"]);
  });
});
