// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type CurrencyCode, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  institutions,
  expectedCashflows,
  institutionStatusEvents,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import {
  recordOfficialStatus,
  retractOfficialStatus,
  runMigrations,
  seedReferenceData,
} from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema, recordBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance, recordBalance } from "../balances/balance-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { setManualRateInputSchema } from "../fx/fx-schemas";
import { setManualRate } from "../fx/fx-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { createAlertRepository } from "./alert-repository";
import { refreshAlerts, setAlertThresholds } from "./alert-service";
import { createExposureBatch } from "./exposure-job";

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

function pyg(): CurrencyCode {
  const parsed = parseCurrencyCode("PYG");
  if (!parsed.ok) throw new Error("PYG");
  return parsed.value;
}

async function refresh(context: TenantContext, asOf = AS_OF): Promise<void> {
  const refreshed = await refreshAlerts(context, {
    ...createCoverageDependencies(connection.db, asOf),
    alerts: createAlertRepository(connection.db),
    baseCurrency: pyg(),
  });
  if (!refreshed.ok) throw new Error(refreshed.error.code);
}

const list = (context: TenantContext, isResolved = false) =>
  createAlertRepository(connection.db).listAlerts(context.tenantId, { isResolved, limit: 50 });
const rules = async (context: TenantContext, isResolved = false) =>
  (await list(context, isResolved)).map(({ rule }) => rule).sort();

async function update(context: TenantContext, positionId: string, principalAmount: string, asOfDate: string) {
  const input = recordBalanceInputSchema.parse({ positionId, principalAmount, asOfDate });
  const recorded = await recordBalance(context, input, createBalanceRepository(connection.db));
  if (!recorded.ok) throw new Error(recorded.error.code);
}

/** A household with most of its money in cash, so only the rule under test fires. */
async function createCashRichHousehold(name: string) {
  const context = await createHousehold(name);
  await add(context, await openAccount(context, "Home", null), "cash", "2000000000");
  return context;
}

describe("household alerts (ADR-0027 §4)", () => {
  it("opens one alert per cause, keeps it current, resolves it, and opens a new one if it returns", async () => {
    const ana = await createCashRichHousehold("Ana");
    const account = await openAccount(ana, "Bank", await findInstitutionId("citibank"));
    const positionId = await add(ana, account, "time_deposit", "300000000");
    await refresh(ana);
    await refresh(ana);
    const [alert, ...others] = await list(ana);
    expect(others).toEqual([]);
    expect(alert).toMatchObject({
      rule: "over_cap",
      institutionName: "Citibank N.A.",
      memberName: "Ana",
      details: { amount: { amount: "71700000", currency: "PYG" } },
      isRead: false,
    });

    const alerts = createAlertRepository(connection.db);
    await alerts.markAllRead(ana.tenantId);
    await update(ana, positionId, "250000000", "2026-12-10");
    await refresh(ana);
    expect(await list(ana)).toMatchObject([
      { id: alert?.id, isRead: true, details: { amount: { amount: "21700000" } } },
    ]);
    expect(await alerts.countOpenAlerts(ana.tenantId)).toEqual({ open: 1, unread: 0 });

    await update(ana, positionId, "100000000", "2026-12-11");
    await refresh(ana);
    expect(await list(ana)).toEqual([]);
    expect(await list(ana, true)).toMatchObject([{ id: alert?.id, resolvedOn: AS_OF }]);

    await update(ana, positionId, "400000000", "2026-12-12");
    await refresh(ana);
    expect(await list(ana)).toMatchObject([{ rule: "over_cap", isRead: false }]);
    expect((await list(ana))[0]?.id).not.toBe(alert?.id);
  });

  it("doesn't take an alert as solved when an exchange rate is missing", async () => {
    const bruno = await createCashRichHousehold("Bruno");
    const account = await openAccount(bruno, "Bank", await findInstitutionId("citibank"));
    const positionId = await add(bruno, account, "time_deposit", "300000000");
    await refresh(bruno);
    await add(bruno, account, "savings_account", "10", "USD");
    await update(bruno, positionId, "1000000", "2026-12-10");
    await refresh(bruno);
    expect(await rules(bruno)).toEqual(["over_cap"]);
    const input = setManualRateInputSchema.parse({
      base: "USD",
      quote: "PYG",
      rateDate: "2026-12-20",
      rate: "7000",
    });
    await setManualRate(bruno, input, createFxRateRepository(connection.db));
    await refresh(bruno);
    expect(await rules(bruno)).toEqual([]);
  });

  it("uses the household's own thresholds", async () => {
    const carla = await createHousehold("Carla");
    const account = await openAccount(carla, "Bank", await findInstitutionId("citibank"));
    await add(carla, account, "time_deposit", "80000000");
    await add(carla, account, "bank_subordinated_bond", "20000000");
    await refresh(carla);
    expect(await list(carla)).toHaveLength(2);
    expect(await rules(carla)).toEqual(["institution_concentration", "subordinated_debt"]);
    const alerts = createAlertRepository(connection.db);
    await setAlertThresholds(carla, { concentrationPercent: null, subordinatedPercent: "25" }, alerts);
    await refresh(carla);
    expect(await rules(carla)).toEqual([]);
  });

  it("tells affected households about an official status, and only them, and corrects it if it's withdrawn", async () => {
    const diego = await createCashRichHousehold("Diego");
    const elena = await createCashRichHousehold("Elena");
    const account = await openAccount(diego, "Bank", await findInstitutionId("banco_do_brasil"));
    await add(diego, account, "savings_account", "1000000");
    const input = {
      jurisdictionCode: "py",
      packKey: "banco_do_brasil",
      status: "intervened",
      effectiveDate: isoDate("2026-12-20"),
      sourceUrl: "https://example.org/notice",
      asOf: AS_OF,
    } as const;
    const recorded = await recordOfficialStatus(connection.db, input);
    if (recorded.outcome !== "recorded") throw new Error(recorded.outcome);
    expect(await recordOfficialStatus(connection.db, input)).toEqual({
      outcome: "already_recorded",
      eventId: recorded.eventId,
    });
    await refresh(diego);
    await refresh(elena);
    expect(await list(diego)).toMatchObject([
      { rule: "institution_status", details: { status: "intervened" } },
    ]);
    expect(await list(elena)).toEqual([]);

    // Another household's own marking never counts for Diego; Diego's own does.
    const institutionId = await findInstitutionId("banco_do_brasil");
    const mark = (context: TenantContext, status: string) =>
      connection.db.insert(institutionStatusEvents).values({
        institutionId,
        tenantId: context.tenantId,
        status,
        effectiveDate: "2026-12-22",
      });
    await mark(elena, "active");
    await refresh(diego);
    expect(await rules(diego)).toEqual(["institution_status"]);

    expect(await retractOfficialStatus(connection.db, { eventId: recorded.eventId, asOf: AS_OF })).toBe(
      "retracted",
    );
    await refresh(diego);
    await refresh(elena);
    expect(await list(diego)).toMatchObject([
      { rule: "institution_status_corrected", details: { status: "intervened" } },
    ]);
    expect(await list(elena)).toEqual([]);
    const [bank] = await connection.db.select().from(institutions).where(eq(institutions.id, institutionId));
    expect(bank?.status).toBe("active");
    await mark(diego, "in_resolution");
    await refresh(diego);
    expect(await rules(diego)).toEqual(["institution_status", "institution_status_corrected"]);
  });

  it("flags missed payments, and no other household sees or changes them", async () => {
    const fabio = await createCashRichHousehold("Fabio");
    const gina = await createCashRichHousehold("Gina");
    const account = await openAccount(fabio, "Bank", await findInstitutionId("citibank"));
    const positionId = await add(fabio, account, "time_deposit", "1000000");
    await connection.db.insert(expectedCashflows).values({
      tenantId: fabio.tenantId,
      positionId,
      kind: "coupon",
      unadjustedDate: "2026-11-01",
      dueDate: "2026-11-01",
      amount: "5000",
      currency: "PYG",
      status: "missed",
      termsHash: "x",
    });
    await refresh(fabio);
    await refresh(gina);
    await createAlertRepository(connection.db).markAllRead(gina.tenantId);
    expect(await list(gina)).toEqual([]);
    expect(await list(fabio)).toMatchObject([{ rule: "missed_payment", positionId, isRead: false }]);
  });

  it("the daily job checks every household once per date", async () => {
    const hugo = await createCashRichHousehold("Hugo");
    const account = await openAccount(hugo, "Bank", await findInstitutionId("citibank"));
    await add(hugo, account, "time_deposit", "300000000");
    const batch = createExposureBatch(connection.db, pyg());
    const first = await batch({ asOf: AS_OF, batchSize: 100 });
    expect(first).toMatchObject({ failedCount: 0, isDone: true });
    expect(first.processedCount).toBeGreaterThan(5);
    expect(await rules(hugo)).toEqual(["over_cap"]);
    expect(await batch({ asOf: AS_OF, batchSize: 100 })).toEqual({
      processedCount: 0,
      failedCount: 0,
      isDone: true,
    });
    // The job's settings row keeps the default thresholds.
    const thresholds = await createAlertRepository(connection.db).findThresholds(hugo.tenantId);
    expect([thresholds.concentration?.toString(), thresholds.subordinated?.toString()]).toEqual([
      "0.5",
      "0.1",
    ]);
  });
});
