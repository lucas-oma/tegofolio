// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  accounts,
  activities,
  auditEvents,
  authSessions,
  createDatabaseConnection,
  tenantMembers,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { listDemoJurisdictions } from "@tego/jurisdictions-loader/demo";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { accountResponseSchema, toAccountResponse } from "../accounts/account-response";
import { createOwnerRepository } from "../accounts/owner-repository";
import { createActivityRepository } from "../activities/activity-repository";
import { activityResponseSchema } from "../activities/activity-response";
import { createBalanceRepository } from "../balances/balance-repository";
import { positionResponseSchema, toPositionResponses } from "../balances/position-response";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { netWorthResponseSchema, toNetWorthResponse } from "../net-worth/net-worth-response";
import { getNetWorth } from "../net-worth/net-worth-service";
import { createResolutionRepository, isPaymentPaused } from "../resolutions/resolution-repository";
import { createSettlementRepository } from "../resolutions/settlement-repository";
import { createExampleRepository } from "./example-repository";
import { deleteExample, openExample } from "./example-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

function isoDate(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}
const AS_OF = isoDate("2026-12-26");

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

/** A person with their own household, open in one session. */
async function createPerson(name: string): Promise<TenantContext> {
  const { db } = connection;
  const userId = uuidv7();
  const tenantId = parseEntityId("tenant", uuidv7());
  if (!tenantId.ok) throw new Error("id");
  await db.insert(users).values({ id: userId, name, email: `${userId}@example.org` });
  await db.insert(tenants).values({ id: tenantId.value, name, slug: tenantId.value, createdAt: new Date() });
  await db.insert(tenantMembers).values({
    id: uuidv7(),
    organizationId: tenantId.value,
    userId,
    role: "owner",
    createdAt: new Date("2026-01-01"),
  });
  await db.insert(authSessions).values({
    id: uuidv7(),
    token: uuidv7(),
    userId,
    expiresAt: new Date("2030-01-01"),
    updatedAt: new Date(),
  });
  return { userId, userName: name, tenantId: tenantId.value, role: "owner" };
}

async function open(context: TenantContext, jurisdictionCode: string, asOf = AS_OF): Promise<TenantContext> {
  const opened = await openExample(
    context,
    {
      jurisdictionCode,
      language: "en",
      asOf,
      getLabels: (institution) => ({
        accountName: `Claims: ${institution}`,
        insuredClaim: "Insured",
        uncoveredClaim: "Uncovered",
      }),
    },
    connection.db,
  );
  if (!opened.ok) throw new Error(opened.error.code);
  return { ...context, tenantId: opened.value.tenantId };
}

const listAccounts = (context: TenantContext) =>
  createAccountRepository(connection.db).listAccounts(context.tenantId);

describe("example household (ADR-0032)", () => {
  it.each(listDemoJurisdictions())("loads the %s example whatever the date", async (jurisdictionCode) => {
    // Month ends, a leap day, and holidays: dates move with the day it's opened.
    for (const date of ["2026-12-26", "2026-08-31", "2027-01-01", "2028-02-29"]) {
      const asOf = isoDate(date);
      const person = await createPerson("Ana");
      const example = await open(person, jurisdictionCode, asOf);
      expect((await listAccounts(example)).length).toBeGreaterThan(4);
      expect(await listAccounts(person)).toEqual([]);
      const coverage = await getHouseholdCoverage(example, createCoverageDependencies(connection.db, asOf));
      if (!coverage.ok) throw new Error(coverage.error.code);
      // Payments were recorded up to the day; the failed bank's are paused, as at home.
      const stopped = await createResolutionRepository(connection.db).listStoppedPositions(
        example.tenantId,
        asOf,
      );
      const overdue = await createCashflowRepository(connection.db).listOverdueCashflows(example.tenantId);
      expect(overdue.filter((payment) => !isPaymentPaused(stopped, payment))).toEqual([]);
    }
  });

  it.each(listDemoJurisdictions())(
    "is described by the public API's schemas (%s)",
    async (jurisdictionCode) => {
      const example = await open(await createPerson("Ana"), jurisdictionCode);
      const { db } = connection;
      const coverage = await getHouseholdCoverage(example, createCoverageDependencies(db, AS_OF));
      if (!coverage.ok) throw new Error(coverage.error.code);

      const positions = toPositionResponses(coverage.value);
      expect(positions.length).toBeGreaterThan(4);
      expect(z.array(z.strictObject(positionResponseSchema.shape)).parse(positions)).toEqual(positions);
      // One value per product, the same that net worth counts.
      expect(new Set(positions.map(({ id }) => id)).size).toBe(positions.length);
      expect(positions.filter(({ value }) => value !== null)).toHaveLength(coverage.value.holdings.length);
      expect(positions.some(({ isFrozen }) => isFrozen)).toBe(coverage.value.frozen.size > 0);

      const owners = await createOwnerRepository(db).listAccountOwners(example.tenantId);
      const accountResponses = (await listAccounts(example)).map((account) =>
        toAccountResponse(account, owners),
      );
      expect(z.array(z.strictObject(accountResponseSchema.shape)).parse(accountResponses)).toEqual(
        accountResponses,
      );
      expect(accountResponses.every((account) => account.owners.length > 0)).toBe(true);

      const page = await createActivityRepository(db).listActivities(example.tenantId, { limit: 100 });
      // The US example has balances only, so its ledger is empty.
      expect((page?.data.length ?? 0) > 0).toBe(jurisdictionCode === "py");
      expect(z.array(z.strictObject(activityResponseSchema.shape)).parse(page?.data)).toEqual(page?.data);

      const baseCurrency = parseCurrencyCode(jurisdictionCode === "us" ? "USD" : "PYG");
      if (!baseCurrency.ok) throw new Error("currency");
      const netWorth = await getNetWorth(example, coverage.value, {
        baseCurrency: baseCurrency.value,
        fxRates: createFxRateRepository(db),
      });
      if (!netWorth.ok) throw new Error(netWorth.error.code);
      const response = toNetWorthResponse(netWorth.value, AS_OF);
      expect(z.strictObject(netWorthResponseSchema.shape).parse(response)).toEqual(response);
    },
  );

  it("shows a failure being paid and money above the cap in Paraguay", async () => {
    const example = await open(await createPerson("Ana"), "py");
    const [settlement] = await createSettlementRepository(connection.db).listSettlements(example.tenantId);
    const [share] = settlement?.shares ?? [];
    // The pack's cap; the rest of the deposit and its interest is a claim.
    expect(share?.insured.amount.toFixed()).toBe("228300000");
    expect(share?.claim.amount.greaterThan(31_700_000)).toBe(true);
    const savings = (
      await createBalanceRepository(connection.db).listPositionsWithLatestBalance(example.tenantId)
    ).find(({ instrument }) => instrument.name === "Everyday savings");
    // 85 million, plus the two payouts.
    expect(Number(savings?.latest?.principalAmount)).toBe(125_000_000);
  });

  it("opens the same example again, and the person's own household stays the default", async () => {
    const person = await createPerson("Beto");
    const [first, second] = await Promise.all([open(person, "us"), open(person, "us")]);
    expect(first.tenantId).toBe(second.tenantId);
    expect((await open(person, "py")).tenantId).toBe(first.tenantId);
    const examples = createExampleRepository(connection.db);
    expect(await examples.isExample(first.tenantId)).toBe(true);
    expect(await examples.isExample(person.tenantId)).toBe(false);
    expect(await examples.findOwnHousehold(person.userId)).toBe(person.tenantId);
  });

  it("deletes only the example, closes it in every session, and records it", async () => {
    const { db } = connection;
    const person = await createPerson("Carla");
    const stranger = await createPerson("Dora");
    const example = await open(person, "py");
    const examples = createExampleRepository(db);
    await db
      .update(authSessions)
      .set({ activeOrganizationId: example.tenantId })
      .where(eq(authSessions.userId, person.userId));

    // Never a real household, and never someone else's example.
    expect(await examples.deleteExample(person.tenantId, person.userId)).toBe(false);
    expect(await examples.deleteExample(example.tenantId, stranger.userId)).toBe(false);
    expect((await deleteExample(stranger, examples)).ok).toBe(false);
    expect((await listAccounts(example)).length).toBeGreaterThan(4);

    // It works from either household.
    expect((await deleteExample(example, examples)).ok).toBe(true);
    for (const table of [accounts, activities]) {
      expect(await db.select().from(table).where(eq(table.tenantId, example.tenantId))).toEqual([]);
    }
    expect(await db.select().from(tenants).where(eq(tenants.id, example.tenantId))).toEqual([]);
    expect(await db.select().from(tenants).where(eq(tenants.id, person.tenantId))).toHaveLength(1);
    const [session] = await db.select().from(authSessions).where(eq(authSessions.userId, person.userId));
    expect(session?.activeOrganizationId).toBeNull();
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.userId, person.userId));
    expect(audit.map(({ action }) => action)).toEqual(
      expect.arrayContaining(["example_created", "example_deleted"]),
    );
    // The ledger still refuses any other deletion.
    const other = await open(person, "py");
    await expect(db.delete(activities).where(eq(activities.tenantId, other.tenantId))).rejects.toThrow();
  });
});
