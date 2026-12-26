// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  accounts,
  activities,
  auditEvents,
  createDatabaseConnection,
  expectedCashflows,
  findBusinessDayCalendar,
  institutions,
  institutionStatusEvents,
  positions,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, asc, eq, ne } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount, deleteAccount, renameAccount } from "../accounts/account-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { createDataTransferRepository } from "../data-transfer/data-transfer-repository";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { correctDepositTerms } from "../fixed-income/correct-deposit-terms";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { addDepositInputSchema, correctDepositTermsInputSchema } from "../fixed-income/deposit-schemas";
import { addDeposit } from "../fixed-income/deposit-service";
import { createReceiptRepository } from "../fixed-income/receipt-repository";
import { recordReceiptInputSchema } from "../fixed-income/receipt-schemas";
import { recordPaymentReceived, undoPaymentReceived } from "../fixed-income/receipt-service";
import { createRolloverRepository } from "../fixed-income/rollover-repository";
import { rolloverInputSchema } from "../fixed-income/rollover-schemas";
import { renewDeposit, undoRenewal } from "../fixed-income/rollover-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createProductRepository } from "./product-repository";
import { deleteProduct, renameProduct } from "./product-service";

/* A monthly deposit of ₲100,000,000 at 9.5%: 31 days pay ₲806,849 and 28 days ₲728,767. */

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let bankId: string;

function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}
const AS_OF = isoDate("2026-03-20");

const TERMS = {
  principalAmount: "100000000",
  annualRatePercent: "9.5",
  startDate: "2026-01-15",
  maturityDate: "2026-04-15",
  couponFrequency: "monthly",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  earlyRedemption: { type: "not_allowed" },
};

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
  const [bank] = await connection.db.select().from(institutions).where(eq(institutions.packKey, "citibank"));
  if (bank === undefined) throw new Error("bank");
  bankId = bank.id;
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

const repositories = () => ({
  accounts: createAccountRepository(connection.db),
  institutions: createInstitutionRepository(connection.db),
  products: createProductRepository(connection.db),
  deposits: createDepositRepository(connection.db),
  cashflows: createCashflowRepository(connection.db),
  receipts: createReceiptRepository(connection.db),
  rollovers: createRolloverRepository(connection.db),
  resolutions: createResolutionRepository(connection.db),
  loadCalendar: (reference: Parameters<typeof findBusinessDayCalendar>[1]) =>
    findBusinessDayCalendar(connection.db, reference),
});

async function openAccount(context: TenantContext): Promise<string> {
  const account = await createAccount(
    context,
    { name: "Main", kind: "bank", institutionId: bankId },
    repositories(),
  );
  if (!account.ok) throw new Error(account.error.code);
  return account.value.accountId;
}

async function add(context: TenantContext, accountId: string, changes = {}, asOf = AS_OF): Promise<string> {
  const added = await addDeposit(
    context,
    addDepositInputSchema.parse({
      ...TERMS,
      ...changes,
      accountId,
      instrumentType: "time_deposit",
      aliasKey: "cda",
      name: "House",
      currency: "PYG",
    }),
    { ...repositories(), asOf },
  );
  if (!added.ok) throw new Error(added.error.code);
  return added.value.positionId;
}

/** The household and the deposit each test changes. */
async function createDeposit(name: string, changes = {}) {
  const context = await createHousehold(name);
  const accountId = await openAccount(context);
  return { context, accountId, positionId: await add(context, accountId, changes) };
}

async function correct(context: TenantContext, positionId: string, changes = {}, asOf = AS_OF) {
  const result = await correctDepositTerms(
    context,
    correctDepositTermsInputSchema.parse({ ...TERMS, ...changes, positionId }),
    { ...repositories(), asOf },
  );
  return result.ok ? "ok" : result.error.code;
}

async function remove(context: TenantContext, positionId: string, asOf = AS_OF) {
  const result = await deleteProduct(context, { positionId }, { ...repositories(), asOf });
  return result.ok ? "ok" : result.error.code;
}

/** Payments still due or recorded, in order. */
async function listPayments(positionId: string) {
  return connection.db
    .select({
      id: expectedCashflows.id,
      kind: expectedCashflows.kind,
      date: expectedCashflows.unadjustedDate,
      amount: expectedCashflows.amount,
      status: expectedCashflows.status,
    })
    .from(expectedCashflows)
    .where(and(eq(expectedCashflows.positionId, positionId), ne(expectedCashflows.status, "cancelled")))
    .orderBy(asc(expectedCashflows.unadjustedDate), asc(expectedCashflows.kind));
}
const amounts = async (positionId: string) =>
  (await listPayments(positionId)).map(({ amount, status }) => [Number(amount), status]);

async function receive(context: TenantContext, positionId: string, amount: string): Promise<string> {
  const [first] = await listPayments(positionId);
  if (first === undefined) throw new Error("payment");
  const recorded = await recordPaymentReceived(
    context,
    recordReceiptInputSchema.parse({ cashflowId: first.id, receivedOn: "2026-02-16", amount }),
    { ...repositories(), asOf: AS_OF },
  );
  if (!recorded.ok) throw new Error(recorded.error.code);
  return first.id;
}

async function undo(context: TenantContext, cashflowId: string): Promise<void> {
  const undone = await undoPaymentReceived(context, { cashflowId }, { ...repositories(), asOf: AS_OF });
  if (!undone.ok) throw new Error(undone.error.code);
}

const listOpen = async (context: TenantContext) =>
  (await createBalanceRepository(connection.db).listPositionsWithLatestBalance(context.tenantId)).map(
    ({ positionId }) => positionId,
  );

const listAudit = async (context: TenantContext) =>
  (
    await connection.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.tenantId, context.tenantId))
      .orderBy(asc(auditEvents.createdAt), asc(auditEvents.id))
  ).map(({ action, entityId, userId, metadata }) => ({ action, entityId, userId, metadata }));

describe("correcting a deposit's terms (ADR-0031)", () => {
  it("works out the pending payments again and keeps the recorded one", async () => {
    const { context, positionId } = await createDeposit("Ana", { annualRatePercent: "8.5" });
    await receive(context, positionId, "806849");
    expect(await correct(context, positionId)).toBe("ok");
    expect(await amounts(positionId)).toEqual([
      // Worked out at 8.5% and received in full.
      [721918, "paid"],
      [728767, "late"],
      [806849, "expected"],
      [100000000, "expected"],
    ]);
    const deposit = await createDepositRepository(connection.db).findDeposit(context.tenantId, positionId);
    expect(deposit?.instrument.terms).toMatchObject({
      rate: "0.095",
      calendar: { jurisdictionCode: "py", calendarKey: "py_national" },
    });
    expect(await listAudit(context)).toEqual([
      { action: "position_terms_corrected", entityId: positionId, userId: context.userId, metadata: {} },
    ]);
  });

  it("moves its dates, cancelling payments that are no longer due", async () => {
    const { context, positionId } = await createDeposit("Bruno");
    expect(await correct(context, positionId, { startDate: "2026-02-15", maturityDate: "2026-05-15" })).toBe(
      "ok",
    );
    expect((await listPayments(positionId)).map(({ kind, date }) => [kind, date])).toEqual([
      ["coupon", "2026-03-15"],
      ["coupon", "2026-04-15"],
      ["coupon", "2026-05-15"],
      ["principal", "2026-05-15"],
    ]);
    const [position] = await connection.db.select().from(positions).where(eq(positions.id, positionId));
    expect(position?.openedOn).toBe("2026-02-15");
  });

  it("asks to undo a recorded payment that doesn't fit, then accepts the correction", async () => {
    const { context, positionId } = await createDeposit("Carla", { annualRatePercent: "95" });
    // The real payment looks partial against the mistyped rate.
    const cashflowId = await receive(context, positionId, "806849");
    expect((await amounts(positionId))[0]?.[1]).toBe("partial");
    expect(await correct(context, positionId)).toBe("recorded_payments_conflict");
    await undo(context, cashflowId);
    expect(await correct(context, positionId)).toBe("ok");
    await receive(context, positionId, "806849");
    expect((await amounts(positionId))[0]).toEqual([806849, "paid"]);
    expect(await correct(context, positionId, { maturityDate: "2026-04-20" })).toBe(
      "recorded_payments_conflict",
    );
  });

  it("refuses impossible terms and other households' deposits", async () => {
    const { context, positionId } = await createDeposit("Dora");
    expect(await correct(context, positionId, { maturityDate: "2026-01-01" })).toBe("invalid_terms");
    expect(await correct(await createHousehold("Eva"), positionId)).toBe("position_not_found");
    // 32 days after 16 February.
    expect((await amounts(positionId))[0]).toEqual([806849, "missed"]);
  });

  it("corrects a renewal but not its start, and not a deposit already renewed", async () => {
    const { context, positionId } = await createDeposit("Fabio");
    const asOf = isoDate("2026-04-20");
    const renewed = await renewDeposit(
      context,
      rolloverInputSchema.parse({
        positionId,
        annualRatePercent: "80",
        maturityDate: "2026-07-15",
        reinvestInterest: false,
      }),
      { ...repositories(), asOf },
    );
    if (!renewed.ok) throw new Error(renewed.error.code);
    const renewal = renewed.value.positionId;
    const terms = { annualRatePercent: "8", startDate: "2026-04-15", maturityDate: "2026-07-15" };
    expect(await correct(context, positionId, {}, asOf)).toBe("product_renewed");
    expect(await correct(context, renewal, { ...terms, startDate: "2026-04-14" }, asOf)).toBe(
      "renewal_start_fixed",
    );
    expect(await correct(context, renewal, terms, asOf)).toBe("ok");
    // 30 days at 8%.
    expect((await amounts(renewal))[0]).toEqual([657534, "expected"]);
    expect(await remove(context, positionId, asOf)).toBe("product_renewed");
    expect(await remove(context, renewal, asOf)).toBe("product_renewed");
  });
});

describe("undoing a renewal (ADR-0033)", () => {
  const asOf = isoDate("2026-04-20");
  const renew = async (
    context: TenantContext,
    positionId: string,
    maturityDate = "2026-07-15",
    on = asOf,
  ) => {
    const renewed = await renewDeposit(
      context,
      rolloverInputSchema.parse({ positionId, annualRatePercent: "8", maturityDate, reinvestInterest: true }),
      { ...repositories(), asOf: on },
    );
    if (!renewed.ok) throw new Error(renewed.error.code);
    return renewed.value.positionId;
  };
  const undoRenewalOf = async (context: TenantContext, positionId: string, on = asOf) => {
    const undone = await undoRenewal(context, { positionId }, { ...repositories(), asOf: on });
    return undone.ok ? undone.value.previousPositionId : undone.error.code;
  };

  it("leaves the previous deposit as it was, keeping payments recorded before renewing", async () => {
    const { context, positionId } = await createDeposit("Marta");
    await receive(context, positionId, "806849");
    const before = await amounts(positionId);
    const renewal = await renew(context, positionId);
    expect((await amounts(positionId)).slice(-2).map(([, status]) => status)).toEqual(["paid", "paid"]);

    expect(await undoRenewalOf(await createHousehold("Nora"), renewal)).toBe("position_not_found");
    expect(await undoRenewalOf(context, positionId)).toBe("position_not_found");
    expect(await undoRenewalOf(context, renewal)).toBe(positionId);
    expect((await amounts(positionId)).map(([amount]) => amount)).toEqual(before.map(([amount]) => amount));
    expect((await amounts(positionId)).map(([, status]) => status)).toEqual([
      "paid",
      "missed",
      "late",
      "late",
    ]);
    expect(await listOpen(context)).toEqual([positionId]);
    const [position] = await connection.db.select().from(positions).where(eq(positions.id, positionId));
    expect(position?.closedOn).toBeNull();
    // The coupon received, the two payments that moved, and their two reversals.
    expect(
      await connection.db.select().from(activities).where(eq(activities.tenantId, context.tenantId)),
    ).toHaveLength(5);
    expect(await listAudit(context)).toEqual([
      { action: "position_renewal_undone", entityId: renewal, userId: context.userId, metadata: {} },
    ]);
    expect(await undoRenewalOf(context, renewal)).toBe("position_not_found");
  });

  it("lets the previous deposit be corrected and renewed again, or deleted", async () => {
    const { context, positionId } = await createDeposit("Oscar", { annualRatePercent: "8.5" });
    await undoRenewalOf(context, await renew(context, positionId));
    const [exported] = await createDataTransferRepository(connection.db).listDepositsForExport(
      context.tenantId,
    );
    expect(exported?.isRenewed).toBe(false);
    expect(await correct(context, positionId, {}, asOf)).toBe("ok");
    const again = await renew(context, positionId);
    // ₲100,000,000 plus the last month at the corrected rate.
    const [last] = (await listPayments(again)).slice(-1);
    expect(Number(last?.amount)).toBe(100806849);
    expect(await undoRenewalOf(context, again)).toBe(positionId);
    expect(await remove(context, positionId, asOf)).toBe("ok");
    expect(await listOpen(context)).toEqual([]);
  });

  it("goes one renewal at a time, and asks to undo payments first", async () => {
    const { context, positionId } = await createDeposit("Pablo");
    const first = await renew(context, positionId, "2026-05-15");
    const later = isoDate("2026-05-20");
    const second = await renew(context, first, "2026-08-14", later);
    expect(await undoRenewalOf(context, first, later)).toBe("product_renewed");
    const [payment] = await listPayments(second);
    if (payment === undefined) throw new Error("payment");
    const on = isoDate("2026-06-20");
    const recorded = await recordPaymentReceived(
      context,
      recordReceiptInputSchema.parse({ cashflowId: payment.id, receivedOn: "2026-06-16", amount: "1000" }),
      { ...repositories(), asOf: on },
    );
    expect(recorded.ok).toBe(true);
    expect(await undoRenewalOf(context, second, on)).toBe("product_has_payments");
    await undoPaymentReceived(context, { cashflowId: payment.id }, { ...repositories(), asOf: on });
    expect(await undoRenewalOf(context, second, on)).toBe(first);
    expect(await undoRenewalOf(context, first, on)).toBe(positionId);
  });

  it("changes nothing while the institution is failed", async () => {
    const { context, positionId } = await createDeposit("Rosa");
    const renewal = await renew(context, positionId);
    await connection.db.insert(institutionStatusEvents).values({
      tenantId: context.tenantId,
      institutionId: bankId,
      status: "in_resolution",
      effectiveDate: "2026-04-18",
      source: {},
    });
    expect(await undoRenewalOf(context, renewal)).toBe("product_at_failed_institution");
  });
});

describe("renaming and deleting (ADR-0031)", () => {
  it("deletes a product everywhere, keeps its rows, and says who did it", async () => {
    const { context, positionId } = await createDeposit("Gina");
    const { cashflows } = repositories();
    expect(await cashflows.listOverdueCashflows(context.tenantId)).toHaveLength(2);
    expect(await remove(await createHousehold("Hugo"), positionId)).toBe("position_not_found");
    expect(await remove(context, positionId)).toBe("ok");
    expect(await listOpen(context)).toEqual([]);
    expect(await cashflows.listOverdueCashflows(context.tenantId)).toEqual([]);
    expect(await connection.db.select().from(positions).where(eq(positions.id, positionId))).toHaveLength(1);
    expect(await listAudit(context)).toEqual([
      { action: "position_deleted", entityId: positionId, userId: context.userId, metadata: {} },
    ]);
    expect(await remove(context, positionId)).toBe("position_not_found");
  });

  it("asks to undo the payments first", async () => {
    const { context, positionId } = await createDeposit("Irma");
    const cashflowId = await receive(context, positionId, "806849");
    expect(await remove(context, positionId)).toBe("product_has_payments");
    await undo(context, cashflowId);
    expect(await remove(context, positionId)).toBe("ok");
    // What was recorded and undone stays in the ledger.
    expect(
      await connection.db.select().from(activities).where(eq(activities.tenantId, context.tenantId)),
    ).toHaveLength(2);
  });

  it("changes nothing while the institution is failed", async () => {
    const { context, positionId } = await createDeposit("Jorge");
    await connection.db.insert(institutionStatusEvents).values({
      tenantId: context.tenantId,
      institutionId: bankId,
      status: "in_resolution",
      effectiveDate: "2026-03-10",
      source: {},
    });
    expect(await remove(context, positionId)).toBe("product_at_failed_institution");
    expect(await correct(context, positionId)).toBe("product_at_failed_institution");
  });

  it("renames, and deletes an account only when it's empty", async () => {
    const { context, accountId, positionId } = await createDeposit("Karen");
    const { products, accounts: accountRepository, deposits } = repositories();
    const stranger = await createHousehold("Luis");
    const rename = { positionId, name: "New house" };
    expect((await renameProduct(stranger, rename, products)).ok).toBe(false);
    expect((await renameProduct(context, rename, products)).ok).toBe(true);
    expect((await deposits.findDeposit(context.tenantId, positionId))?.instrument.name).toBe("New house");
    expect((await renameAccount(stranger, { accountId, name: "X" }, accountRepository)).ok).toBe(false);
    expect((await renameAccount(context, { accountId, name: "Savings" }, accountRepository)).ok).toBe(true);
    expect((await accountRepository.findAccount(context.tenantId, accountId))?.name).toBe("Savings");

    const removeAccount = async (by: TenantContext) => {
      const result = await deleteAccount(by, { accountId }, accountRepository);
      return result.ok ? "ok" : result.error.code;
    };
    expect(await removeAccount(stranger)).toBe("account_not_found");
    expect(await removeAccount(context)).toBe("account_has_products");
    expect(await remove(context, positionId)).toBe("ok");
    expect(await removeAccount(context)).toBe("ok");
    expect(await accountRepository.listAccounts(context.tenantId)).toEqual([]);
    expect(await connection.db.select().from(accounts).where(eq(accounts.id, accountId))).toHaveLength(1);
  });
});
