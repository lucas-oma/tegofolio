// SPDX-License-Identifier: AGPL-3.0-only
import {
  parseCurrencyCode,
  parseEntityId,
  parseIsoDate,
  roundMoney,
  sumMoney,
  type IsoDate,
} from "@tego/core";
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
import { BREAKDOWN_DIMENSIONS, type BreakdownDimension } from "../breakdown/breakdown-dimension";
import { getBreakdown } from "../breakdown/breakdown-service";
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
import { getNetWorthHistory } from "../net-worth/net-worth-history-service";
import { getNetWorth } from "../net-worth/net-worth-service";
import {
  getClaimBalance,
  listStoppedDeposits,
  recordClaimPayment,
  setExpectedRecovery,
  transferClaim,
  undoClaimPayment,
} from "./claim-payment-service";
import { createPayoutStageRepository } from "./payout-stage-repository";
import { addPayoutStage, listPayoutStages, removePayoutStage } from "./payout-stage-service";
import { createResolutionRepository } from "./resolution-repository";
import {
  addPayoutStageInputSchema,
  markInstitutionStatusInputSchema,
  recordClaimPaymentInputSchema,
  settleInstitutionInputSchema,
  transferClaimInputSchema,
  transferPositionsInputSchema,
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
import { createTransferRepository } from "./transfer-repository";
import { transferPositions, undoTransfer } from "./transfer-service";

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
      institutions: createInstitutionRepository(connection.db),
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
  // However it's divided, it adds up to the same.
  for (const dimension of BREAKDOWN_DIMENSIONS) {
    const breakdown = await getBreakdown(context, coverage.value, dimension, dependencies);
    if (!breakdown.ok) throw new Error(breakdown.error.code);
    const parts = sumMoney(
      breakdown.value.parts.map(({ total }) => total),
      PYG,
    );
    expect(roundMoney(parts)).toEqual(roundMoney(breakdown.value.owned));
    expect(roundMoney(breakdown.value.netWorth)).toEqual(roundMoney(netWorth.value.total));
  }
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

/** The parts of what's owned, as `part amount`. */
async function divide(context: TenantContext, dimension: BreakdownDimension): Promise<string[]> {
  const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, AS_OF));
  if (!coverage.ok) throw new Error(coverage.error.code);
  const breakdown = await getBreakdown(context, coverage.value, dimension, {
    baseCurrency: PYG,
    fxRates: createFxRateRepository(connection.db),
  });
  if (!breakdown.ok) throw new Error(breakdown.error.code);
  return breakdown.value.parts.map(({ key, total }) => `${key} ${total.amount.toFixed(0)}`);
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
        institutions: createInstitutionRepository(connection.db),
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
    expect(await divide(ana, "coverage")).toEqual(["covered 228300000", "netted 50000000"]);
    expect(await divide(ana, "institution")).toEqual([`${bank} 278300000`]);
    const input = await propose(ana, bank);
    expect(input.shares).toMatchObject([{ insured: "228300000", netted: "50000000", claim: "21700000" }]);
    expect(await settle(beto, input)).toBe("nothing_to_settle");
    expect(await settle(ana, input)).toBeUndefined();
    expect(await settle(ana, input)).toBe("already_settled");

    expect(await summarize(ana)).toEqual({ netWorth: "228300000", failed: [] });
    expect(await listOpen(ana)).toEqual(["claim PYG 0", "claim PYG 228300000"]);
    // The insurance owes it now, so no insurance covers it, and it's still from the bank's country.
    expect(await divide(ana, "coverage")).toEqual(["claimed 228300000"]);
    expect(await divide(ana, "institution")).toEqual(["failed 228300000"]);
    expect(await divide(ana, "country")).toEqual(["PY 228300000"]);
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

  it("keeps net worth before the failure, whether or not it was settled since", async () => {
    const ana = await createHousehold("Ana");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(ana, bank);
    await add(ana, account, "time_deposit", "300000000");
    await add(ana, account, "liability", "50000000");
    await markFailure(ana, bank);
    const listTotals = async () => {
      const dependencies = createCoverageDependencies(connection.db, AS_OF);
      const points = await getNetWorthHistory(ana, { ...dependencies, baseCurrency: PYG, months: 12 });
      return points.map(({ date, total }) => [date, total?.amount.toString()]);
    };
    const expected = [
      ["2026-10-31", "250000000"],
      [AS_OF, "228300000"],
    ];
    const whileFrozen = await listTotals();
    expect([whileFrozen[0], whileFrozen.at(-1)]).toEqual(expected);
    expect(await settle(ana, await propose(ana, bank))).toBeUndefined();
    const onceSettled = await listTotals();
    expect(onceSettled).toEqual(whileFrozen);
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

describe("payments after a failure (ADR-0028 §5)", () => {
  const paymentDependencies = () => ({
    settlements: settlements(),
    balances: createBalanceRepository(connection.db),
    resolutions: createResolutionRepository(connection.db),
    asOf: AS_OF,
  });
  const onlyClaim = async (context: TenantContext) => {
    const [settlement] = await settlements().listSettlements(context.tenantId);
    const [share] = settlement?.shares ?? [];
    if (settlement === undefined || share === undefined) throw new Error("not settled");
    const { householdMemberId, currency } = share;
    return { settlement, share, ids: { settlementId: settlement.settlementId, householdMemberId, currency } };
  };
  /** `undefined` when recorded, or the error code. */
  const pay = async (
    context: TenantContext,
    amount: string,
    extra: { kind?: string; receivedOn?: string; depositToPositionId?: string | undefined } = {},
    payer = context,
  ) => {
    const { ids } = await onlyClaim(context);
    const input = recordClaimPaymentInputSchema.parse({
      ...ids,
      kind: "insurance_payout",
      receivedOn: "2026-11-06",
      amount,
      ...extra,
    });
    const paid = await recordClaimPayment(payer, input, paymentDependencies());
    return paid.ok ? undefined : paid.error.code;
  };
  const undoPayment = async (context: TenantContext, index: number, undoer = context) => {
    const { ids, share } = await onlyClaim(context);
    const activityId = share.payments[index]?.activityId ?? "";
    const undone = await undoClaimPayment(
      undoer,
      { settlementId: ids.settlementId, activityId },
      paymentDependencies(),
    );
    return undone.ok ? undefined : undone.error.code;
  };
  const expectRecovery = async (context: TenantContext, expected: string | null) => {
    const { ids } = await onlyClaim(context);
    const saved = await setExpectedRecovery(context, { ...ids, expected }, paymentDependencies());
    return saved.ok ? undefined : saved.error.code;
  };
  /** ADR-0028 §8: ₲300M less a ₲50M debt at the failed bank, and an empty savings account elsewhere. */
  const createSettledHousehold = async (name: string) => {
    const person = await createHousehold(name);
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(person, bank);
    await add(person, account, "time_deposit", "300000000");
    await add(person, account, "liability", "50000000");
    await add(
      person,
      await openAccount(person, await findInstitutionId("banco_atlas")),
      "savings_account",
      "0",
    );
    await markFailure(person, bank);
    const settled = await settle(person, await propose(person, bank));
    if (settled !== undefined) throw new Error(settled);
    const savings = (
      await createBalanceRepository(connection.db).listPositionsWithLatestBalance(person.tenantId)
    ).find(({ instrument }) => instrument.instrumentType === "savings_account");
    if (savings === undefined) throw new Error("no savings");
    return { person, bank, savings: savings.positionId };
  };
  const netWorthOf = async (context: TenantContext) => (await summarize(context)).netWorth;

  it("moves what arrives into a product, and only what's recovered adds to net worth", async () => {
    const { person, savings } = await createSettledHousehold("Hugo");
    const { person: other } = await createSettledHousehold("Ines");
    expect(await pay(person, "121760000", { depositToPositionId: savings })).toBeUndefined();
    expect(await listOpen(person)).toEqual([
      "claim PYG 0",
      "claim PYG 106540000",
      "savings_account PYG 121760000",
    ]);
    expect(await netWorthOf(person)).toBe("228300000");

    const recovery = { kind: "claim_recovery", receivedOn: "2026-11-10", depositToPositionId: savings };
    expect(await pay(person, "5000000", recovery)).toBeUndefined();
    expect(await netWorthOf(person)).toBe("233300000");
    expect((await onlyClaim(person)).share.payments).toMatchObject([
      { kind: "insurance_payout", date: "2026-11-06", depositedIn: "savings_account" },
      { kind: "claim_recovery", date: "2026-11-10", depositedIn: "savings_account" },
    ]);
    expect(await undoOnlySettlement(person)).toBe("settlement_has_payments");

    // Another household sees and changes nothing.
    expect(await listOpen(other)).toEqual(["claim PYG 0", "claim PYG 228300000", "savings_account PYG 0"]);
    expect(await pay(person, "1", {}, other)).toBe("not_found");
    expect(await undoPayment(person, 0, other)).toBe("payment_not_found");
    expect(await pay(other, "1", { depositToPositionId: savings })).toBe("position_not_found");

    // Undoing the first one also takes it out of the later balance the second one produced.
    expect(await undoPayment(person, 0)).toBeUndefined();
    expect(await listOpen(person)).toEqual([
      "claim PYG 0",
      "claim PYG 228300000",
      "savings_account PYG 5000000",
    ]);
    expect(await undoPayment(person, 0)).toBeUndefined();
    expect(await netWorthOf(person)).toBe("228300000");
    expect(await undoOnlySettlement(person)).toBeUndefined();
  });

  it("takes payments above the insured part off the rest, and refuses impossible ones", async () => {
    const { person } = await createSettledHousehold("Juan");
    expect(await pay(person, "250000001")).toBe("payment_exceeds_claims");
    expect(await pay(person, "21700001", { kind: "claim_recovery" })).toBe("payment_exceeds_claims");
    expect(await pay(person, "0")).toBe("invalid_request");
    expect(await pay(person, "1", { receivedOn: "2026-11-02" })).toBe("payment_before_failure");
    expect(await pay(person, "1", { receivedOn: "2026-11-21" })).toBe("receipt_in_future");
    expect(await pay(person, "240000000")).toBeUndefined();
    const { insuredLeft, claimLeft } = getClaimBalance((await onlyClaim(person)).share);
    expect([insuredLeft, claimLeft].map(({ amount }) => amount.toFixed())).toEqual(["0", "10000000"]);
    // Two at once can't take more than what's left.
    const both = await Promise.all([pay(person, "6000000"), pay(person, "6000000")]);
    expect(both.filter((code) => code === undefined)).toHaveLength(1);
    expect(both).toContain("payment_exceeds_claims");
  });

  it("doesn't touch a balance recorded after the payment, which already includes it", async () => {
    const { person, savings } = await createSettledHousehold("Katia");
    const record = (asOfDate: string, principalAmount: string) =>
      recordBalance(
        person,
        { positionId: savings, asOfDate, principalAmount },
        createBalanceRepository(connection.db),
      );
    expect((await record("2026-11-12", "130000000")).ok).toBe(true);
    expect(await pay(person, "121760000", { depositToPositionId: savings })).toBeUndefined();
    expect(await listOpen(person)).toContain("savings_account PYG 130000000");
    expect(await undoPayment(person, 0)).toBeUndefined();
    expect(await listOpen(person)).toContain("savings_account PYG 130000000");

    // Nor when the balance came between the payment and undoing it.
    expect(await pay(person, "1000000", { receivedOn: "2026-11-13", depositToPositionId: savings })).toBe(
      undefined,
    );
    expect(await listOpen(person)).toContain("savings_account PYG 131000000");
    expect((await record("2026-11-15", "90000000")).ok).toBe(true);
    expect(await undoPayment(person, 0)).toBeUndefined();
    expect(await listOpen(person)).toContain("savings_account PYG 90000000");
  });

  it("counts only what the household expects to recover, and shows the rest as a loss", async () => {
    const { person, savings } = await createSettledHousehold("Leo");
    expect(await expectRecovery(person, "21700001")).toBe("expected_exceeds_claim");
    expect(await expectRecovery(person, "8700000")).toBeUndefined();
    expect(await netWorthOf(person)).toBe("237000000");
    // Part of it arrives: net worth stays the same.
    const recovery = { kind: "claim_recovery", depositToPositionId: savings };
    expect(await pay(person, "5000000", recovery)).toBeUndefined();
    expect(await netWorthOf(person)).toBe("237000000");
    expect(await expectRecovery(person, "16700000")).toBeUndefined();
    expect(await netWorthOf(person)).toBe("250000000");
    expect(await expectRecovery(person, null)).toBeUndefined();
    expect(await netWorthOf(person)).toBe("233300000");

    // An estimate doesn't stop the settlement from being undone.
    expect(await expectRecovery(person, "0")).toBeUndefined();
    expect(await undoPayment(person, 0)).toBeUndefined();
    expect(await undoOnlySettlement(person)).toBeUndefined();
    expect(await listOpen(person)).toEqual([
      "liability PYG 50000000",
      "savings_account PYG 0",
      "time_deposit PYG 300000000",
    ]);
  });

  it("follows a settled deposit's money in its returns", async () => {
    const mara = await createHousehold("Mara");
    const bank = await findInstitutionId("citibank");
    const added = await addDeposit(
      mara,
      addDepositInputSchema.parse({
        accountId: await openAccount(mara, bank),
        instrumentType: "time_deposit",
        name: "No interest",
        currency: "PYG",
        principalAmount: "300000000",
        annualRatePercent: "0",
        startDate: "2026-04-15",
        maturityDate: "2027-04-15",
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
    await markFailure(mara, bank);
    expect(await settle(mara, await propose(mara, bank))).toBeUndefined();
    const returnsOf = async () => {
      const [returns] = await calculateReturnsByCurrency(
        { tenantId: mara.tenantId, asOf: AS_OF },
        {
          returns: createReturnsRepository(connection.db),
          loadCalendar,
          frozen: await listStoppedDeposits(mara, paymentDependencies()),
        },
      );
      return [
        returns?.value.amount.toNumber(),
        returns?.twr.ok ? returns.twr.value.cumulative.toNumber() : null,
      ];
    };
    const [settledValue, settledTwr] = await returnsOf();
    expect(settledValue).toBeCloseTo(300_000_000, 0);
    expect(settledTwr).toBeCloseTo(0, 10);
    expect(await pay(mara, "100000000")).toBeUndefined();
    const [paidValue, paidTwr] = await returnsOf();
    expect(paidValue).toBeCloseTo(200_000_000, 0);
    expect(paidTwr).toBeCloseTo(0, 10);
    // The uncovered 71.7M is given up: that's 71.7 of the 200 left.
    expect(await expectRecovery(mara, "0")).toBeUndefined();
    const [lostValue, lostTwr] = await returnsOf();
    expect(lostValue).toBeCloseTo(128_300_000, 0);
    expect(lostTwr).toBeCloseTo(-71.7 / 200, 10);
  });

  it("shows what each stage should pay, only to the household that added it", async () => {
    const { person, bank } = await createSettledHousehold("Nico");
    const { person: other } = await createSettledHousehold("Olga");
    const stages = createPayoutStageRepository(connection.db);
    const dependencies = {
      stages,
      resolutions: createResolutionRepository(connection.db),
      settlements: settlements(),
      owners: createOwnerRepository(connection.db),
      asOf: AS_OF,
    };
    const addStage = async (extra: Record<string, unknown>) => {
      const base = { institutionId: bank, currency: "PYG", debtTreatment: "ignored" };
      const saved = await addPayoutStage(
        person,
        addPayoutStageInputSchema.parse({ ...base, ...extra }),
        dependencies,
      );
      return saved.ok ? undefined : saved.error.code;
    };
    const list = async (context: TenantContext) => {
      const [settlement] = await settlements().listSettlements(context.tenantId);
      return listPayoutStages(context, bank, settlement, dependencies);
    };
    const later = { payableOn: "2026-12-10", cumulativeCeiling: "371760000", note: "Newspaper" };
    expect(await addStage(later)).toBeUndefined();
    expect(await addStage({ payableOn: "2026-11-06", cumulativeCeiling: "121760000" })).toBeUndefined();
    const small = { maximumBalance: "10000000", debtTreatment: "debtors_excluded" };
    expect(
      await addStage({ payableOn: "2026-11-05", cumulativeCeiling: "10000000", ...small }),
    ).toBeUndefined();
    expect(await addStage({ payableOn: "2026-11-05", cumulativeCeiling: "0" })).toBe("invalid_request");
    const own = await list(person);
    expect(own.map(({ payouts }) => payouts.map(({ amount }) => amount?.amount.toFixed()))).toEqual([
      ["0"],
      ["121760000"],
      ["128240000"],
    ]);
    expect(own.map(({ isOfficial, note }) => [isOfficial, note])).toEqual([
      [false, undefined],
      [false, undefined],
      [false, "Newspaper"],
    ]);
    expect(await list(other)).toEqual([]);

    const stageId = own[0]?.stageId ?? "";
    expect((await removePayoutStage(other, stageId, stages)).ok).toBe(false);
    expect((await removePayoutStage(person, stageId, stages)).ok).toBe(true);
    expect(await list(person)).toHaveLength(2);
    expect(await undoOnlySettlement(person)).toBeUndefined();
    expect((await list(person)).map(({ payouts }) => payouts)).toEqual([[], []]);
  });
});

describe("moving to an acquirer (ADR-0028 §6)", () => {
  const ACQUIRER = "banco_atlas";
  const transfers = () => createTransferRepository(connection.db);
  const cashflows = () => createCashflowRepository(connection.db);
  const addTimeDeposit = async (context: TenantContext, accountId: string, principalAmount: string) => {
    const added = await addDeposit(
      context,
      addDepositInputSchema.parse({
        accountId,
        instrumentType: "time_deposit",
        name: "Quarterly",
        currency: "PYG",
        principalAmount,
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
        institutions: createInstitutionRepository(connection.db),
        deposits: createDepositRepository(connection.db),
        cashflows: cashflows(),
        loadCalendar,
        asOf: AS_OF,
      },
    );
    if (!added.ok) throw new Error(added.error.code);
    return added.value.positionId;
  };
  const move = async (
    context: TenantContext,
    positionIds: readonly string[],
    extra: Record<string, unknown> = {},
  ) => {
    const input = transferPositionsInputSchema.parse({
      institutionId: await findInstitutionId("citibank"),
      acquirerInstitutionId: await findInstitutionId(ACQUIRER),
      transferredOn: "2026-11-10",
      positionIds,
      ...extra,
    });
    const moved = await transferPositions(context, input, {
      transfers: transfers(),
      institutions: createInstitutionRepository(connection.db),
      resolutions: createResolutionRepository(connection.db),
      asOf: AS_OF,
    });
    return moved.ok ? undefined : moved.error.code;
  };
  const undoMove = async (context: TenantContext, positionId: string) => {
    const undone = await undoTransfer(context, positionId, transfers());
    return undone.ok ? undefined : undone.error.code;
  };
  const receive = async (context: TenantContext, cashflowId: string) => {
    const received = await recordPaymentReceived(
      context,
      { cashflowId, receivedOn: "2026-11-15", amount: "2394521" },
      { receipts: createReceiptRepository(connection.db), cashflows: cashflows(), loadCalendar, asOf: AS_OF },
    );
    return received.ok ? undefined : received.error.code;
  };
  const returnsOf = async (context: TenantContext) => {
    const [returns] = await calculateReturnsByCurrency(
      { tenantId: context.tenantId, asOf: AS_OF },
      {
        returns: createReturnsRepository(connection.db),
        loadCalendar,
        frozen: await listStoppedDeposits(context, {
          settlements: settlements(),
          resolutions: createResolutionRepository(connection.db),
          asOf: AS_OF,
        }),
      },
    );
    return returns;
  };
  const coverageAt = async (context: TenantContext) => {
    const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, AS_OF));
    if (!coverage.ok) throw new Error(coverage.error.code);
    return coverage.value.institutions.map(({ name }) => name);
  };

  it("keeps a deposit's payments and returns, as if the bank hadn't failed, and can be undone", async () => {
    const ana = await createHousehold("Ana");
    const beto = await createHousehold("Beto");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(ana, bank);
    const deposit = await addTimeDeposit(ana, account, "100000000");
    await add(ana, account, "savings_account", "7000000");
    await add(ana, account, "liability", "2000000");
    await createOwnerRepository(connection.db).addOwner(ana.tenantId, account, {
      kind: "external",
      name: "Sofía",
    });
    const [firstCoupon, secondCoupon] = await cashflows().listExpectedCashflows(ana.tenantId, deposit);
    expect(await receive(ana, firstCoupon?.id ?? "")).toBeUndefined();
    const before = await returnsOf(ana);
    const netWorth = await summarize(ana);

    await markFailure(ana, bank);
    const frozen = await summarize(ana);
    const frozenReturns = await returnsOf(ana);
    expect(frozenReturns?.value.amount.lessThan(before?.value.amount ?? 0)).toBe(true);
    const all = (
      await createBalanceRepository(connection.db).listPositionsWithLatestBalance(ana.tenantId)
    ).map(({ positionId }) => positionId);
    expect(await move(beto, all)).toBe("settlement_outdated");
    expect(await move(ana, all, { transferredOn: "2026-11-02" })).toBe("payment_before_failure");
    expect(await move(ana, all, { transferredOn: "2026-11-21" })).toBe("receipt_in_future");
    expect(await move(ana, all, { acquirerInstitutionId: bank })).toBe("invalid_request");
    expect(await move(ana, all)).toBeUndefined();
    expect(await move(ana, all)).toBe("settlement_outdated");

    expect(await summarize(ana)).toEqual(netWorth);
    expect(await returnsOf(ana)).toEqual(before);
    expect(await coverageAt(ana)).toHaveLength(1);
    const moved = await transfers().listTransfers(ana.tenantId);
    expect(moved.map(({ name, isFromClaim }) => [name, isFromClaim])).toEqual(
      [
        ["liability", false],
        ["Quarterly", false],
        ["savings_account", false],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    // One account at the acquirer, with the same owners.
    const accountsNow = await createAccountRepository(connection.db).listAccounts(ana.tenantId);
    expect(accountsNow).toHaveLength(2);
    const newAccount = accountsNow.find(({ id }) => id !== account);
    const owners = (await createOwnerRepository(connection.db).listAccountOwners(ana.tenantId)).filter(
      ({ accountId }) => accountId === newAccount?.id,
    );
    expect(owners.map(({ name }) => name)).toEqual(["Ana", "Sofía"]);

    // The schedule goes on there: the paid coupon stays paid, and later ones can be received.
    const there = moved.find(({ name }) => name === "Quarterly")?.positionId ?? "";
    expect(await transfers().findTransferredTo(ana.tenantId, deposit)).toBe(there);
    await syncPositionCashflows(
      { tenantId: ana.tenantId, positionId: there, asOf: AS_OF },
      { cashflows: cashflows(), loadCalendar },
    );
    const schedule = await cashflows().listExpectedCashflows(ana.tenantId, there);
    expect(schedule.map(({ id }) => id)).toContain(firstCoupon?.id);
    expect(schedule).toHaveLength(5);
    expect(schedule[0]?.status).not.toBe("missed");
    expect(await receive(ana, secondCoupon?.id ?? "")).toBeUndefined();
    expect(await undoMove(ana, there)).toBe("transfer_in_use");
    const reversed = await createReceiptRepository(connection.db).reverseReceipts(
      ana.tenantId,
      secondCoupon?.id ?? "",
      AS_OF,
      ana.userId,
    );
    expect(reversed).toBe(1);

    expect(await undoMove(beto, there)).toBe("position_not_found");
    for (const { positionId } of moved) expect(await undoMove(ana, positionId)).toBeUndefined();
    expect(await summarize(ana)).toEqual(frozen);
    expect(await returnsOf(ana)).toEqual(frozenReturns);
    expect(await createAccountRepository(connection.db).listAccounts(ana.tenantId)).toHaveLength(1);
  });

  it("moves what's owed after an advance, above the cap (ADR-0028 §8)", async () => {
    const caro = await createHousehold("Caro");
    const bank = await findInstitutionId("citibank");
    const account = await openAccount(caro, bank);
    await add(caro, account, "time_deposit", "300000000");
    await add(caro, account, "liability", "50000000");
    await add(caro, await openAccount(caro, await findInstitutionId("banco_basa")), "savings_account", "0");
    await markFailure(caro, bank);
    expect(await settle(caro, await propose(caro, bank))).toBeUndefined();
    const balances = createBalanceRepository(connection.db);
    const savings = (await balances.listPositionsWithLatestBalance(caro.tenantId)).find(
      ({ instrument }) => instrument.instrumentType === "savings_account",
    );
    const dependencies = {
      settlements: settlements(),
      balances,
      resolutions: createResolutionRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
      deposits: createDepositRepository(connection.db),
      cashflows: cashflows(),
      loadCalendar,
      savingsName: "Savings",
      asOf: AS_OF,
    };
    const [settlement] = await settlements().listSettlements(caro.tenantId);
    const claim = {
      settlementId: settlement?.settlementId,
      householdMemberId: settlement?.shares[0]?.householdMemberId,
      currency: "PYG",
      receivedOn: "2026-11-06",
    };
    const advance = await recordClaimPayment(
      caro,
      recordClaimPaymentInputSchema.parse({
        ...claim,
        kind: "insurance_payout",
        amount: "121760000",
        depositToPositionId: savings?.positionId,
      }),
      dependencies,
    );
    expect(advance.ok).toBe(true);
    const transfer = async (amount: string, destination: Record<string, unknown>) => {
      const saved = await transferClaim(
        caro,
        transferClaimInputSchema.parse({
          ...claim,
          receivedOn: "2026-11-18",
          acquirerInstitutionId: await findInstitutionId(ACQUIRER),
          amount,
          destination,
        }),
        dependencies,
      );
      return saved.ok ? undefined : saved.error.code;
    };
    expect(await transfer("128240001", { type: "new_savings" })).toBe("payment_exceeds_claims");
    expect(await createAccountRepository(connection.db).listAccounts(caro.tenantId)).toHaveLength(3);
    expect(await transfer("128240000", { type: "new_savings" })).toBeUndefined();
    expect((await summarize(caro)).netWorth).toBe("250000000");
    expect(await listOpen(caro)).toEqual([
      "claim PYG 0",
      "claim PYG 0",
      "savings_account PYG 121760000",
      "savings_account PYG 128240000",
    ]);

    // Undoing it removes the product and the account it opened; an existing product just gets its money back.
    const undoLast = async () => {
      const [now] = await settlements().listSettlements(caro.tenantId);
      const activityId = now?.shares[0]?.payments.at(-1)?.activityId ?? "";
      const undone = await undoClaimPayment(
        caro,
        { settlementId: now?.settlementId ?? "", activityId },
        dependencies,
      );
      return undone.ok ? undefined : undone.error.code;
    };
    expect(await undoLast()).toBeUndefined();
    expect((await summarize(caro)).netWorth).toBe("228300000");
    expect(await createAccountRepository(connection.db).listAccounts(caro.tenantId)).toHaveLength(3);
    const existing = { type: "existing", positionId: savings?.positionId };
    expect(await transfer("128240000", existing)).toBeUndefined();
    expect(await listOpen(caro)).toContain("savings_account PYG 250000000");
    expect(await undoLast()).toBeUndefined();
    expect(await listOpen(caro)).toContain("savings_account PYG 121760000");
  });

  it("goes on with part of a deposit on the same terms, and leaves the rest to claim", async () => {
    const dana = await createHousehold("Dana");
    const bank = await findInstitutionId("citibank");
    const deposit = await addTimeDeposit(dana, await openAccount(dana, bank), "300000000");
    await markFailure(dana, bank);
    expect(await settle(dana, await propose(dana, bank))).toBeUndefined();
    const settledReturns = await returnsOf(dana);
    const [settlement] = await settlements().listSettlements(dana.tenantId);
    const dependencies = {
      settlements: settlements(),
      balances: createBalanceRepository(connection.db),
      resolutions: createResolutionRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
      deposits: createDepositRepository(connection.db),
      cashflows: cashflows(),
      loadCalendar,
      savingsName: "Savings",
      asOf: AS_OF,
    };
    const transfer = async (amount: string, positionId: string) => {
      const saved = await transferClaim(
        dana,
        transferClaimInputSchema.parse({
          settlementId: settlement?.settlementId,
          householdMemberId: settlement?.shares[0]?.householdMemberId,
          currency: "PYG",
          receivedOn: "2026-11-20",
          acquirerInstitutionId: await findInstitutionId(ACQUIRER),
          amount,
          destination: { type: "same_terms", positionId },
        }),
        dependencies,
      );
      return saved.ok ? undefined : saved.error.code;
    };
    expect(await transfer("250000000", uuidv7())).toBe("terms_not_available");
    expect(await transfer("250000000", deposit)).toBeUndefined();
    const [moved] = await transfers().listTransfers(dana.tenantId);
    expect(moved).toMatchObject({ name: "Quarterly", isFromClaim: true, source: { institutionId: bank } });
    const schedule = await cashflows().listExpectedCashflows(dana.tenantId, moved?.positionId ?? "");
    expect(schedule.map(({ dueDate, kind }) => [dueDate, kind])).toEqual([
      ["2027-01-15", "coupon"],
      ["2027-04-15", "coupon"],
      ["2027-04-15", "principal"],
    ]);
    // The money is worth the same the day it moves.
    const after = await returnsOf(dana);
    expect(
      after?.value.amount
        .minus(settledReturns?.value.amount ?? 0)
        .abs()
        .lessThan(1),
    ).toBe(true);
    expect(await undoMove(dana, moved?.positionId ?? "")).toBe("position_not_found");
    expect(await undoOnlySettlement(dana)).toBe("settlement_has_payments");

    const [now] = await settlements().listSettlements(dana.tenantId);
    const undone = await undoClaimPayment(
      dana,
      {
        settlementId: now?.settlementId ?? "",
        activityId: now?.shares[0]?.payments[0]?.activityId ?? "",
      },
      dependencies,
    );
    expect(undone.ok).toBe(true);
    expect(await transfers().listTransfers(dana.tenantId)).toEqual([]);
    expect(await returnsOf(dana)).toEqual(settledReturns);
    expect(await undoOnlySettlement(dana)).toBeUndefined();
  });
});
