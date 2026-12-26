// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  activities,
  createDatabaseConnection,
  expectedCashflows,
  findBusinessDayCalendar,
  institutions,
  instruments,
  positions,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import { addOperatorHoliday, runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, asc, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCashflowRepository, type CashflowRepository } from "./cashflow-repository";
import { syncPositionCashflows, type CalendarLoader } from "./cashflow-service";
import { createDepositRepository } from "./deposit-repository";
import { addDepositInputSchema } from "./deposit-schemas";
import { addDeposit } from "./deposit-service";
import { createReceiptRepository } from "./receipt-repository";
import { recordReceiptInputSchema } from "./receipt-schemas";
import { recordPaymentReceived, undoPaymentReceived } from "./receipt-service";
import { createReconcileBatch } from "./reconcile-job";
import { createReturnsRepository } from "./returns-repository";
import {
  calculateDepositValues,
  calculateReturnsByCurrency,
  calculateReturnsInBaseCurrency,
} from "./returns-service";
import { createRolloverRepository } from "./rollover-repository";
import { rolloverInputSchema } from "./rollover-schemas";
import { renewDeposit } from "./rollover-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let cashflows: CashflowRepository;
let loadCalendar: CalendarLoader;
let ana: TenantContext;
let bruno: TenantContext;
let anaAccountId: string;

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

async function createHousehold(name: string): Promise<TenantContext> {
  const userId = uuidv7();
  const tenantId = parseEntityId("tenant", uuidv7());
  if (!tenantId.ok) throw new Error("id");
  await connection.db.insert(users).values({ id: userId, name, email: `${name.toLowerCase()}@example.org` });
  await connection.db
    .insert(tenants)
    .values({ id: tenantId.value, name, slug: name.toLowerCase(), createdAt: new Date() });
  return { userId, userName: name, tenantId: tenantId.value, role: "owner" };
}

/** A monthly-coupon CDA: 100,000,000 PYG at 9.5%, 15 Jan → 15 Jul 2026, Paraguayan calendar. */
const monthlyCdaTerms = {
  schemaVersion: 1,
  principal: "100000000",
  rate: "0.095",
  startDate: "2026-01-15",
  maturityDate: "2026-07-15",
  couponFrequency: "monthly",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  calendar: { jurisdictionCode: "py", calendarKey: "py_national" },
  earlyRedemption: { type: "not_allowed" },
};

async function addPosition(terms: unknown): Promise<string> {
  const [instrument] = await connection.db
    .insert(instruments)
    .values({
      tenantId: ana.tenantId,
      instrumentType: "time_deposit",
      name: "CDA mensual",
      currency: "PYG",
      valuationMode: "accrual",
      terms,
      startDate: "2026-01-15",
      maturityDate: "2026-07-15",
    })
    .returning({ id: instruments.id });
  if (instrument === undefined) throw new Error("instrument");
  const [position] = await connection.db
    .insert(positions)
    .values({
      tenantId: ana.tenantId,
      accountId: anaAccountId,
      instrumentId: instrument.id,
      openedOn: "2026-01-15",
    })
    .returning({ id: positions.id });
  if (position === undefined) throw new Error("position");
  return position.id;
}

async function rows(positionId: string) {
  return connection.db
    .select({
      id: expectedCashflows.id,
      kind: expectedCashflows.kind,
      dueDate: expectedCashflows.dueDate,
      amount: expectedCashflows.amount,
      status: expectedCashflows.status,
    })
    .from(expectedCashflows)
    .where(eq(expectedCashflows.positionId, positionId))
    .orderBy(asc(expectedCashflows.unadjustedDate), asc(expectedCashflows.kind));
}

function sync(context: TenantContext, positionId: string, asOf: string) {
  return syncPositionCashflows(
    { tenantId: context.tenantId, positionId, asOf: d(asOf) },
    { cashflows, loadCalendar },
  );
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
  cashflows = createCashflowRepository(connection.db);
  loadCalendar = (reference) => findBusinessDayCalendar(connection.db, reference);
  ana = await createHousehold("Ana");
  bruno = await createHousehold("Bruno");
  const [bank] = await connection.db
    .select({ id: institutions.id })
    .from(institutions)
    .where(eq(institutions.packKey, "banco_nacional_de_fomento"));
  if (bank === undefined) throw new Error("institution not seeded");
  const account = await createAccount(
    ana,
    { name: "BNF", kind: "bank", institutionId: bank.id },
    {
      accounts: createAccountRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
    },
  );
  if (!account.ok) throw new Error(account.error.code);
  anaAccountId = account.value.accountId;
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

describe("expected cashflow sync and reconciliation (ADR-0020)", () => {
  it("creates the schedule once, then flags, pays, reverses and moves payments", async () => {
    const positionId = await addPosition(monthlyCdaTerms);

    const first = await sync(ana, positionId, "2026-01-20");
    expect(first).toEqual({
      ok: true,
      value: { insertedCount: 7, updatedCount: 0, cancelledCount: 0, statusChangeCount: 0 },
    });
    expect(await sync(ana, positionId, "2026-01-20")).toEqual({
      ok: true,
      value: { insertedCount: 0, updatedCount: 0, cancelledCount: 0, statusChangeCount: 0 },
    });
    const created = await rows(positionId);
    // 15 Feb and 15 Mar 2026 are Sundays: due on Monday.
    expect(created.slice(0, 3).map(({ dueDate, amount }) => [dueDate, amount])).toEqual([
      ["2026-02-16", "806849.0000000000"],
      ["2026-03-16", "728767.0000000000"],
      ["2026-04-15", "806849.0000000000"],
    ]);
    expect(created.at(-1)).toMatchObject({
      kind: "principal",
      dueDate: "2026-07-15",
      amount: "100000000.0000000000",
    });

    // Nothing arrived by 20 Feb: the February coupon is late.
    await sync(ana, positionId, "2026-02-20");
    const february = (await rows(positionId))[0];
    if (february === undefined) throw new Error("february");
    expect(february.status).toBe("late");

    // The bank pays it (tax withheld counts toward the expected amount).
    const [interest] = await connection.db
      .insert(activities)
      .values([
        {
          tenantId: ana.tenantId,
          accountId: anaAccountId,
          positionId,
          type: "interest",
          activityDate: "2026-02-21",
          amount: "766507",
          currency: "PYG",
          expectedCashflowId: february.id,
        },
        {
          tenantId: ana.tenantId,
          accountId: anaAccountId,
          positionId,
          type: "tax_withholding",
          activityDate: "2026-02-21",
          amount: "40342",
          currency: "PYG",
          expectedCashflowId: february.id,
        },
      ])
      .returning({ id: activities.id });
    if (interest === undefined) throw new Error("interest");
    await sync(ana, positionId, "2026-02-21");
    expect((await rows(positionId))[0]?.status).toBe("paid");

    // The interest entry was a mistake and is reversed: only the tax part remains, so it's partial.
    await connection.db.insert(activities).values({
      tenantId: ana.tenantId,
      accountId: anaAccountId,
      positionId,
      type: "interest",
      activityDate: "2026-02-22",
      amount: "766507",
      currency: "PYG",
      reversesActivityId: interest.id,
    });
    await sync(ana, positionId, "2026-02-22");
    expect((await rows(positionId))[0]?.status).toBe("partial");

    // A decree makes Wednesday 15 April a holiday: the April coupon moves to Thursday 16; settled rows stay.
    await addOperatorHoliday(connection.db, {
      jurisdictionCode: "py",
      calendarKey: "py_national",
      date: d("2026-04-15"),
      label: "Asueto",
      sourceUrl: "https://example.org/decreto",
    });
    const moved = await sync(ana, positionId, "2026-02-23");
    expect(moved.ok && moved.value.insertedCount).toBe(0);
    const after = await rows(positionId);
    expect(after[0]).toMatchObject({ status: "partial", dueDate: "2026-02-16" });
    expect(after[2]).toMatchObject({ dueDate: "2026-04-16", status: "expected" });
  });

  it("never syncs another household's position", async () => {
    const positionId = await addPosition(monthlyCdaTerms);
    expect(await sync(bruno, positionId, "2026-01-20")).toEqual({
      ok: false,
      error: { code: "position_not_found" },
    });
    const leaked = await connection.db
      .select()
      .from(expectedCashflows)
      .where(
        and(eq(expectedCashflows.positionId, positionId), eq(expectedCashflows.tenantId, bruno.tenantId)),
      );
    expect(leaked).toEqual([]);
  });

  it("the daily batch processes each position once per date and moves past invalid terms", async () => {
    const invalidId = await addPosition({ schemaVersion: 1, principal: 5 });
    const batch = createReconcileBatch(connection.db);
    const first = await batch({ asOf: d("2026-03-01"), batchSize: 50 });
    expect(first.isDone).toBe(true);
    expect(first.failedCount).toBe(1);
    expect(first.processedCount).toBeGreaterThanOrEqual(2);
    expect(await batch({ asOf: d("2026-03-01"), batchSize: 50 })).toEqual({
      processedCount: 0,
      failedCount: 0,
      isDone: true,
    });
    const [invalid] = await connection.db
      .select({ reconciledOn: positions.cashflowsReconciledOn })
      .from(positions)
      .where(eq(positions.id, invalidId));
    expect(invalid?.reconciledOn).toBe("2026-03-01");
  });
});

describe("adding a deposit with terms", () => {
  const input = (overrides: Record<string, unknown> = {}) =>
    addDepositInputSchema.parse({
      accountId: anaAccountId,
      instrumentType: "time_deposit",
      aliasKey: "cda",
      name: "CDA casa",
      currency: "PYG",
      principalAmount: "100000000",
      annualRatePercent: "9.5",
      startDate: "2026-01-15",
      maturityDate: "2026-07-15",
      couponFrequency: "monthly",
      dayCount: "act_365_fixed",
      compounding: "simple",
      businessDayConvention: "following",
      earlyRedemption: { type: "not_allowed" },
      ...overrides,
    });
  const add = (context: TenantContext, value: ReturnType<typeof input>) =>
    addDeposit(context, value, {
      accounts: createAccountRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
      deposits: createDepositRepository(connection.db),
      cashflows,
      loadCalendar,
      asOf: d("2026-01-20"),
    });

  it("stores the terms with the product's calendar and creates the payments", async () => {
    const added = await add(ana, input());
    if (!added.ok) throw new Error(added.error.code);
    const deposit = await createDepositRepository(connection.db).findDeposit(
      ana.tenantId,
      added.value.positionId,
    );
    expect(deposit?.instrument.terms).toMatchObject({
      rate: "0.095",
      calendar: { jurisdictionCode: "py", calendarKey: "py_national" },
    });
    const created = await rows(added.value.positionId);
    expect(created).toHaveLength(7);
    expect(created[0]).toMatchObject({ dueDate: "2026-02-16", status: "expected" });
  });

  it("converts early-redemption percentages to fractions", async () => {
    const added = await add(ana, input({ earlyRedemption: { type: "reduced_rate", ratePercent: "2" } }));
    if (!added.ok) throw new Error(added.error.code);
    const deposit = await createDepositRepository(connection.db).findDeposit(
      ana.tenantId,
      added.value.positionId,
    );
    expect(deposit?.instrument.terms).toMatchObject({
      earlyRedemption: { type: "reduced_rate", rate: "0.02" },
    });
  });

  it("rejects impossible terms, foreign products and other households' accounts", async () => {
    expect(await add(ana, input({ maturityDate: "2026-01-01" }))).toEqual({
      ok: false,
      error: { code: "invalid_terms", details: { reason: "maturity_not_after_start" } },
    });
    expect(await add(ana, input({ aliasKey: "certificate_of_deposit" }))).toEqual({
      ok: false,
      error: { code: "product_not_available" },
    });
    expect(await add(bruno, input())).toEqual({ ok: false, error: { code: "account_not_found" } });
  });
});

describe("recording payments received", () => {
  const receiptDependencies = () => ({
    receipts: createReceiptRepository(connection.db),
    cashflows,
    loadCalendar,
    asOf: d("2026-03-01"),
  });
  const record = (context: TenantContext, values: Record<string, string>) =>
    recordPaymentReceived(context, recordReceiptInputSchema.parse(values), receiptDependencies());

  it("marks a payment paid (tax withheld counts), partial, and back again on undo", async () => {
    const positionId = await addPosition(monthlyCdaTerms);
    await sync(ana, positionId, "2026-03-01");
    const [february] = await rows(positionId);
    if (february === undefined) throw new Error("february");
    expect(february.status).toBe("late");

    // 766,507 received + 40,342 withheld = 806,849 expected.
    expect(
      await record(ana, {
        cashflowId: february.id,
        receivedOn: "2026-02-17",
        amount: "766507",
        taxWithheld: "40342",
      }),
    ).toEqual({ ok: true, value: { positionId } });
    expect((await rows(positionId))[0]?.status).toBe("paid");

    // Undo appends reversals: nothing is deleted, and the payment is late again.
    expect(await undoPaymentReceived(ana, { cashflowId: february.id }, receiptDependencies())).toEqual({
      ok: true,
      value: { positionId },
    });
    expect((await rows(positionId))[0]?.status).toBe("late");
    const entries = await connection.db
      .select({ type: activities.type, reverses: activities.reversesActivityId })
      .from(activities)
      .where(eq(activities.positionId, positionId));
    expect(entries).toHaveLength(4);
    expect(entries.filter(({ reverses }) => reverses !== null)).toHaveLength(2);

    await record(ana, { cashflowId: february.id, receivedOn: "2026-02-20", amount: "500000" });
    expect((await rows(positionId))[0]?.status).toBe("partial");
    await record(ana, { cashflowId: february.id, receivedOn: "2026-02-21", amount: "306849" });
    expect((await rows(positionId))[0]?.status).toBe("paid");
  });

  it("refuses future dates and other households' payments", async () => {
    const positionId = await addPosition(monthlyCdaTerms);
    await sync(ana, positionId, "2026-03-01");
    const [february] = await rows(positionId);
    if (february === undefined) throw new Error("february");
    expect(await record(ana, { cashflowId: february.id, receivedOn: "2026-03-02", amount: "1" })).toEqual({
      ok: false,
      error: { code: "receipt_in_future" },
    });
    expect(await record(bruno, { cashflowId: february.id, receivedOn: "2026-02-17", amount: "1" })).toEqual({
      ok: false,
      error: { code: "payment_not_found" },
    });
    expect(await undoPaymentReceived(bruno, { cashflowId: february.id }, receiptDependencies())).toEqual({
      ok: false,
      error: { code: "payment_not_found" },
    });
  });
});

describe("returns (ADR-0023)", () => {
  it("are the contract rate net of tax for a deposit held to maturity and paid in full", async () => {
    const positionId = await addPosition({
      ...monthlyCdaTerms,
      startDate: "2025-01-02",
      maturityDate: "2026-01-02",
      couponFrequency: "at_maturity",
      businessDayConvention: "none",
      calendar: null,
    });
    await sync(ana, positionId, "2026-01-05");
    const [coupon, principal] = await rows(positionId);
    if (coupon === undefined || principal === undefined) throw new Error("rows");
    // 9.5% for 365 days: 9,500,000 of interest, 10% withheld.
    const dependencies = {
      receipts: createReceiptRepository(connection.db),
      cashflows,
      loadCalendar,
      asOf: d("2026-01-05"),
    };
    await recordPaymentReceived(
      ana,
      recordReceiptInputSchema.parse({
        cashflowId: coupon.id,
        receivedOn: "2026-01-02",
        amount: "8550000",
        taxWithheld: "950000",
      }),
      dependencies,
    );
    await recordPaymentReceived(
      ana,
      recordReceiptInputSchema.parse({
        cashflowId: principal.id,
        receivedOn: "2026-01-02",
        amount: "100000000",
      }),
      dependencies,
    );

    const [returns] = await calculateReturnsByCurrency(
      { tenantId: ana.tenantId, asOf: d("2026-01-05"), positionId },
      { returns: createReturnsRepository(connection.db), loadCalendar, frozen: new Map() },
    );
    expect(returns?.currency).toBe("PYG");
    expect(returns?.xirr.ok && returns.xirr.value.minus("0.0855").abs().lessThan("1e-10")).toBe(true);
    expect(returns?.twr.ok && returns.twr.value.cumulative.minus("0.0855").abs().lessThan("1e-20")).toBe(
      true,
    );
    expect(returns?.value.amount.isZero()).toBe(true);

    // In dollars, only once the rate of every date is known: the guaraní went from 7,000 to 7,700.
    const [usd, pyg] = [parseCurrencyCode("USD"), parseCurrencyCode("PYG")];
    if (!usd.ok || !pyg.ok) throw new Error("currency");
    const fxRates = createFxRateRepository(connection.db);
    const returnsIn = (baseCurrency: typeof usd.value, asOf: string) =>
      calculateReturnsInBaseCurrency(
        { tenantId: ana.tenantId, asOf: d(asOf), positionId },
        {
          returns: createReturnsRepository(connection.db),
          loadCalendar,
          frozen: new Map(),
          fxRates,
          baseCurrency,
        },
      );
    expect(await returnsIn(pyg.value, "2026-01-05")).toBeUndefined();
    expect(await returnsIn(usd.value, "2026-01-05")).toEqual({ currency: "USD", returns: undefined });
    await fxRates.setManualRate(ana.tenantId, {
      base: usd.value,
      quote: pyg.value,
      rateDate: d("2025-01-02"),
      rate: "7000",
    });
    await fxRates.setManualRate(ana.tenantId, {
      base: usd.value,
      quote: pyg.value,
      rateDate: d("2026-01-02"),
      rate: "7700",
    });
    const inDollars = (await returnsIn(usd.value, "2026-01-05"))?.returns;
    // 1.0855 × 7,000 / 7,700 − 1
    const expected = new Decimal("1.0855").times(7000).dividedBy(7700).minus(1);
    expect(inDollars?.xirr.ok && inDollars.xirr.value.minus(expected).abs().lessThan("1e-10")).toBe(true);

    // Another household sees nothing.
    expect(
      await calculateReturnsByCurrency(
        { tenantId: bruno.tenantId, asOf: d("2026-01-05"), positionId },
        { returns: createReturnsRepository(connection.db), loadCalendar, frozen: new Map() },
      ),
    ).toEqual([]);
  });
});

describe("renewing a matured deposit (rollover)", () => {
  const dependencies = (asOf: string) => ({
    deposits: createDepositRepository(connection.db),
    rollovers: createRolloverRepository(connection.db),
    cashflows,
    loadCalendar,
    asOf: d(asOf),
  });
  const renew = (context: TenantContext, values: Record<string, unknown>, asOf = "2026-11-17") =>
    renewDeposit(context, rolloverInputSchema.parse(values), dependencies(asOf));

  it("starts the new deposit on the payment date with principal plus interest, and closes the old one", async () => {
    // 100,000,000 at 8% for a year, maturing Saturday 15 August 2026 (also a holiday): paid Monday 17.
    const maturedId = await addPosition({
      ...monthlyCdaTerms,
      startDate: "2025-08-15",
      maturityDate: "2026-08-15",
      rate: "0.08",
      couponFrequency: "at_maturity",
    });
    await sync(ana, maturedId, "2026-11-17");
    expect(
      await renew(ana, {
        positionId: maturedId,
        annualRatePercent: "7.5",
        maturityDate: "2026-08-10",
        reinvestInterest: true,
      }),
    ).toEqual({
      ok: false,
      error: { code: "invalid_terms", details: { reason: "maturity_not_after_start" } },
    });

    const renewed = await renew(ana, {
      positionId: maturedId,
      annualRatePercent: "7.5",
      maturityDate: "2027-08-17",
      reinvestInterest: true,
    });
    if (!renewed.ok) throw new Error(renewed.error.code);
    const deposit = await createDepositRepository(connection.db).findDeposit(
      ana.tenantId,
      renewed.value.positionId,
    );
    expect(deposit?.instrument.terms).toMatchObject({
      principal: "108000000",
      rate: "0.075",
      startDate: "2026-08-17",
      maturityDate: "2027-08-17",
      couponFrequency: "at_maturity",
      calendar: { jurisdictionCode: "py", calendarKey: "py_national" },
    });
    // The matured deposit's final payments are settled by the reinvested money, and it's closed.
    expect((await rows(maturedId)).map(({ status }) => status)).toEqual(["paid", "paid"]);
    const [old] = await connection.db
      .select({ closedOn: positions.closedOn })
      .from(positions)
      .where(eq(positions.id, maturedId));
    expect(old?.closedOn).toBe("2026-08-17");
    expect(await rows(renewed.value.positionId)).toHaveLength(2);

    // On any past day, only one of the two was held.
    const listHeldOn = async (date: string) => {
      const values = await calculateDepositValues(ana.tenantId, {
        returns: createReturnsRepository(connection.db),
        loadCalendar,
        frozen: new Map(),
        asOf: d(date),
        isPast: true,
      });
      return [maturedId, renewed.value.positionId].map((id) => values.get(id)?.principal.amount.toString());
    };
    expect(await listHeldOn("2025-08-14")).toEqual([undefined, undefined]);
    expect(await listHeldOn("2026-07-31")).toEqual(["100000000", undefined]);
    expect(await listHeldOn("2026-08-16")).toEqual(["100000000", undefined]);
    expect(await listHeldOn("2026-08-17")).toEqual([undefined, "108000000"]);

    // The chain's return is continuous: the money moved on 17 August cancels out.
    const [chain] = await calculateReturnsByCurrency(
      { tenantId: ana.tenantId, asOf: d("2026-11-17"), positionIds: [maturedId, renewed.value.positionId] },
      { returns: createReturnsRepository(connection.db), loadCalendar, frozen: new Map() },
    );
    expect(chain?.xirr.ok && chain.xirr.value.greaterThan("0.07") && chain.xirr.value.lessThan("0.085")).toBe(
      true,
    );

    expect(
      await renew(ana, {
        positionId: maturedId,
        annualRatePercent: "7",
        maturityDate: "2027-09-01",
        reinvestInterest: false,
      }),
    ).toEqual({
      ok: false,
      error: { code: "already_renewed" },
    });
  });

  it("only renews matured deposits of the household, and can renew the principal only", async () => {
    const maturedId = await addPosition({
      ...monthlyCdaTerms,
      startDate: "2025-11-03",
      maturityDate: "2026-11-03",
      rate: "0.08",
      couponFrequency: "at_maturity",
    });
    await sync(ana, maturedId, "2026-11-17");
    expect(
      await renew(
        ana,
        {
          positionId: maturedId,
          annualRatePercent: "7",
          maturityDate: "2027-11-03",
          reinvestInterest: false,
        },
        "2026-11-02",
      ),
    ).toEqual({
      ok: false,
      error: { code: "not_matured" },
    });
    expect(
      await renew(bruno, {
        positionId: maturedId,
        annualRatePercent: "7",
        maturityDate: "2027-11-03",
        reinvestInterest: false,
      }),
    ).toEqual({
      ok: false,
      error: { code: "position_not_found" },
    });
    const renewed = await renew(ana, {
      positionId: maturedId,
      annualRatePercent: "7",
      maturityDate: "2027-11-03",
      reinvestInterest: false,
    });
    if (!renewed.ok) throw new Error(renewed.error.code);
    const deposit = await createDepositRepository(connection.db).findDeposit(
      ana.tenantId,
      renewed.value.positionId,
    );
    expect(deposit?.instrument.terms).toMatchObject({ principal: "100000000" });
    // The interest wasn't reinvested: it's still to be recorded when it arrives.
    expect((await rows(maturedId)).map(({ kind, status }) => [kind, status])).toEqual([
      ["coupon", "late"],
      ["principal", "paid"],
    ]);
  });
});
