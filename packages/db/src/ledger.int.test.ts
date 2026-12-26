// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, type TenantId } from "@tego/core";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseConnection, type DatabaseConnection } from "./database";
import { runMigrations } from "./run-migrations";
import {
  accountOwners,
  accounts,
  activities,
  fxRates,
  holdingsSnapshots,
  householdMembers,
  householdSchemeAssignments,
  householdSchemes,
  institutionStatusEvents,
  institutions,
  instruments,
  positions,
  prices,
  resolutionEvents,
  resolutionPayoutStages,
  resolutionSettlements,
  resolutionSettlementShares,
  tenants,
  users,
} from "./schema";
import { seedReferenceData } from "./seed-reference-data";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let tenantId: TenantId;
let userId: string;

/** Postgres error code of a rejected statement (the driver wraps it in `cause`). */
async function rejectionCode(statement: Promise<unknown>): Promise<string | undefined> {
  try {
    await statement;
    return undefined;
  } catch (error: unknown) {
    const cause = (error as { cause?: { code?: string } }).cause;
    return cause?.code ?? (error as { code?: string }).code ?? "unknown";
  }
}

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 2,
  });
  await runMigrations(connection.db);
  const packs = await loadJurisdictionRegistry({});
  if (!packs.ok) throw new Error("invalid packs");
  await seedReferenceData(connection.db, packs.value);

  userId = uuidv7();
  const parsed = parseEntityId("tenant", uuidv7());
  if (!parsed.ok) throw new Error("bad id");
  tenantId = parsed.value;
  await connection.db.insert(users).values({ id: userId, name: "Ana", email: "ana@example.org" });
  await connection.db
    .insert(tenants)
    .values({ id: tenantId, name: "Ana", slug: "ana", createdAt: new Date() });
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

/** A household account with one CDA position, for ledger tests. */
async function createPosition(): Promise<{ accountId: string; positionId: string }> {
  const [account] = await connection.db
    .insert(accounts)
    .values({ tenantId, name: "Banco X", kind: "bank", trackingMode: "transactions" })
    .returning();
  const [instrument] = await connection.db
    .insert(instruments)
    .values({
      tenantId,
      instrumentType: "time_deposit",
      aliasKey: "cda",
      aliasJurisdictionCode: "py",
      name: "CDA 180 días",
      currency: "PYG",
      valuationMode: "accrual",
      startDate: "2026-07-01",
      maturityDate: "2026-12-28",
    })
    .returning();
  if (account === undefined || instrument === undefined) throw new Error("insert failed");
  const [position] = await connection.db
    .insert(positions)
    .values({ tenantId, accountId: account.id, instrumentId: instrument.id, openedOn: "2026-07-01" })
    .returning();
  if (position === undefined) throw new Error("insert failed");
  return { accountId: account.id, positionId: position.id };
}

describe("account owners outside the household (ADR-0027)", () => {
  it("are a member or a name, never both, neither or blank", async () => {
    const { accountId } = await createPosition();
    const [member] = await connection.db
      .insert(householdMembers)
      .values({ tenantId, displayName: "Bruno" })
      .returning();
    const add = (owner: { householdMemberId?: string; externalName?: string }) =>
      rejectionCode(connection.db.insert(accountOwners).values({ tenantId, accountId, ...owner }));
    if (member === undefined) throw new Error("insert failed");
    expect(await add({ externalName: "Sofía" })).toBeUndefined();
    expect(await add({ householdMemberId: member.id })).toBeUndefined();
    expect(await add({ externalName: "Sofía" })).toBe("23505");
    expect(await add({})).toBe("23514");
    expect(await add({ externalName: " " })).toBe("23514");
    expect(await add({ householdMemberId: member.id, externalName: "Bruno" })).toBe("23514");
  });
});

describe("settling a failure (ADR-0028 §4)", () => {
  it("allows one active settlement per institution, and another after undoing it", async () => {
    const [institution] = await connection.db
      .select()
      .from(institutions)
      .where(eq(institutions.packKey, "banco_nacional_de_fomento"));
    const [member] = await connection.db
      .insert(householdMembers)
      .values({ tenantId, displayName: "Carla" })
      .returning();
    if (institution === undefined || member === undefined) throw new Error("insert failed");
    const base = { tenantId, institutionId: institution.id, resolutionDate: "2026-11-03" };
    const settle = (extra: Partial<typeof resolutionSettlements.$inferInsert> = {}) =>
      connection.db
        .insert(resolutionSettlements)
        .values({ ...base, ...extra })
        .returning();

    expect(await rejectionCode(settle({ schemeId: "PY-FGD" }))).toBe("23514");
    expect(await rejectionCode(settle({ undoneBy: userId }))).toBe("23514");
    const [settlement] = await settle({ schemeId: "PY-FGD", rulesHash: "abc", confirmedBy: userId });
    if (settlement === undefined) throw new Error("insert failed");
    expect(await rejectionCode(settle())).toBe("23505");

    const share = (extra: Partial<typeof resolutionSettlementShares.$inferInsert> = {}) =>
      rejectionCode(
        connection.db.insert(resolutionSettlementShares).values({
          tenantId,
          settlementId: settlement.id,
          householdMemberId: member.id,
          currency: "PYG",
          insuredAmount: "228300000",
          nettedAmount: "50000000",
          claimAmount: "21700000",
          ...extra,
        }),
      );
    expect(await share()).toBeUndefined();
    expect(await share()).toBe("23505");
    expect(await share({ currency: "USD" })).toBeUndefined();
    expect(await share({ currency: "EUR", claimAmount: "-1" })).toBe("23514");

    // A position a settlement closed must have a closing date.
    const { positionId } = await createPosition();
    const close = (closedOn: string | null) =>
      rejectionCode(
        connection.db
          .update(positions)
          .set({ closedOn, closedBySettlementId: settlement.id })
          .where(eq(positions.id, positionId)),
      );
    expect(await close(null)).toBe("23514");
    expect(await close("2026-11-03")).toBeUndefined();

    await connection.db
      .update(resolutionSettlements)
      .set({ undoneAt: new Date(), undoneBy: userId })
      .where(eq(resolutionSettlements.id, settlement.id));
    expect(await rejectionCode(settle())).toBeUndefined();
  });
});

describe("payout stages (ADR-0028 §5)", () => {
  it("are official or a household's, with valid amounts, and go with their failure", async () => {
    const [institution] = await connection.db
      .select()
      .from(institutions)
      .where(eq(institutions.packKey, "banco_nacional_de_fomento"));
    if (institution === undefined) throw new Error("missing institution");
    const [event] = await connection.db
      .insert(institutionStatusEvents)
      .values({ institutionId: institution.id, status: "in_resolution", effectiveDate: "2026-11-03" })
      .returning();
    if (event === undefined) throw new Error("insert failed");
    const [resolution] = await connection.db
      .insert(resolutionEvents)
      .values({ statusEventId: event.id })
      .returning();
    if (resolution === undefined) throw new Error("insert failed");
    const add = (extra: Partial<typeof resolutionPayoutStages.$inferInsert> = {}) =>
      rejectionCode(
        connection.db.insert(resolutionPayoutStages).values({
          resolutionEventId: resolution.id,
          payableOn: "2026-11-05",
          cumulativeCeiling: "10000000",
          currency: "PYG",
          ...extra,
        }),
      );
    expect(await add({ maximumBalance: "10000000", debtTreatment: "debtors_excluded" })).toBeUndefined();
    // A household adds what it read about to an official failure, even for the same day.
    expect(await add({ tenantId, cumulativeCeiling: "121760000" })).toBeUndefined();
    expect(await add({ cumulativeCeiling: "0" })).toBe("23514");
    expect(await add({ maximumBalance: "0" })).toBe("23514");
    expect(await add({ debtTreatment: "forgiven" })).toBe("23514");

    await connection.db.delete(institutionStatusEvents).where(eq(institutionStatusEvents.id, event.id));
    expect(await connection.db.select().from(resolutionPayoutStages)).toEqual([]);
  });
});

describe("a household's own coverage (ADR-0030)", () => {
  it("needs a name, one guarantor and valid dates, and applies to an institution or an account", async () => {
    const [institution] = await connection.db
      .select()
      .from(institutions)
      .where(eq(institutions.packKey, "banco_nacional_de_fomento"));
    const [account] = await connection.db
      .insert(accounts)
      .values({ tenantId, name: "Insured", kind: "bank" })
      .returning();
    if (institution === undefined || account === undefined) throw new Error("missing rows");
    const values = {
      tenantId,
      name: "Private policy",
      currency: "PYG",
      effectiveFrom: "2026-01-01",
      rules: {},
      rulesHash: "hash",
    };
    const add = (extra: Partial<typeof householdSchemes.$inferInsert>) =>
      rejectionCode(connection.db.insert(householdSchemes).values({ ...values, ...extra }));
    expect(await add({ guarantorName: "Insurer" })).toBeUndefined();
    expect(await add({ guarantorInstitutionId: institution.id, effectiveTo: "2026-01-01" })).toBeUndefined();
    expect(await add({ name: " " })).toBe("23514");
    expect(await add({ guarantorName: "Insurer", guarantorInstitutionId: institution.id })).toBe("23514");
    expect(await add({ guarantorName: "" })).toBe("23514");
    expect(await add({ currency: "pyg" })).toBe("23514");
    expect(await add({ effectiveTo: "2025-12-31" })).toBe("23514");

    const [scheme] = await connection.db.select().from(householdSchemes).limit(1);
    if (scheme === undefined) throw new Error("missing scheme");
    const assign = (target: { institutionId?: string; accountId?: string }) =>
      rejectionCode(
        connection.db
          .insert(householdSchemeAssignments)
          .values({ tenantId, householdSchemeId: scheme.id, ...target }),
      );
    expect(await assign({ institutionId: institution.id })).toBeUndefined();
    expect(await assign({ accountId: account.id })).toBeUndefined();
    expect(await assign({ institutionId: institution.id })).toBe("23505");
    expect(await assign({ accountId: account.id })).toBe("23505");
    expect(await assign({})).toBe("23514");
    expect(await assign({ institutionId: institution.id, accountId: account.id })).toBe("23514");

    await connection.db.delete(householdSchemes);
    expect(await connection.db.select().from(householdSchemeAssignments)).toEqual([]);
  });
});

describe("ledger schema (ADR-0016)", () => {
  it("seeds official institutions as shared rows", async () => {
    const [bnf] = await connection.db
      .select()
      .from(institutions)
      .where(eq(institutions.packKey, "banco_nacional_de_fomento"));
    expect(bnf).toMatchObject({ origin: "pack", tenantId: null, type: "state_owned_bank", status: "active" });
  });

  it("ties shared and household rows to their origin", async () => {
    // A household institution needs a tenant; a pack institution must not have one.
    expect(
      await rejectionCode(
        connection.db
          .insert(institutions)
          .values({ origin: "user", jurisdictionCode: "py", name: "X", type: "bank" }),
      ),
    ).toBe("23514");
    expect(
      await rejectionCode(
        connection.db.insert(institutions).values({
          origin: "pack",
          tenantId,
          jurisdictionCode: "py",
          packKey: "x",
          name: "X",
          type: "bank",
        }),
      ),
    ).toBe("23514");
    // Local-language types are rejected; only core types are allowed.
    expect(
      await rejectionCode(
        connection.db
          .insert(institutions)
          .values({ origin: "user", tenantId, jurisdictionCode: "py", name: "X", type: "financiera" }),
      ),
    ).toBe("23514");
  });

  it("keeps provider FX rates unique and manual rates private", async () => {
    const providerRate = {
      origin: "provider",
      source: "frankfurter_bcp",
      base: "USD",
      quote: "PYG",
      rateDate: "2026-11-03",
      rate: "6060.86",
    };
    await connection.db.insert(fxRates).values(providerRate);
    expect(await rejectionCode(connection.db.insert(fxRates).values(providerRate))).toBe("23505");
    expect(
      await rejectionCode(
        connection.db.insert(fxRates).values({ ...providerRate, origin: "manual", source: "manual" }),
      ),
    ).toBe("23514");
    expect(await rejectionCode(connection.db.insert(fxRates).values({ ...providerRate, quote: "USD" }))).toBe(
      "23514",
    );
    const [stored] = await connection.db.select().from(fxRates).where(eq(fxRates.source, "frankfurter_bcp"));
    expect(stored?.rate).toBe("6060.8600000000");
  });

  it("keeps shared prices by symbol, and typed ones for a household's product", async () => {
    const { positionId } = await createPosition();
    const [position] = await connection.db.select().from(positions).where(eq(positions.id, positionId));
    if (position === undefined) throw new Error("position");
    const shared = {
      origin: "provider",
      source: "test_source",
      symbol: "ACME",
      priceDate: "2026-11-16",
      price: "123.45",
      currency: "USD",
    };
    const typed = {
      ...shared,
      origin: "manual",
      source: "manual",
      symbol: null,
      tenantId,
      instrumentId: position.instrumentId,
    };
    const reject = (row: typeof prices.$inferInsert) =>
      rejectionCode(connection.db.insert(prices).values(row));
    await connection.db.insert(prices).values([shared, typed]);
    expect(await reject(shared)).toBe("23505");
    expect(await reject(typed)).toBe("23505");

    const otherDay = "2026-11-17";
    // Shared rows never name a household, and typed ones always do.
    expect(await reject({ ...shared, priceDate: otherDay, tenantId })).toBe("23514");
    expect(await reject({ ...typed, priceDate: otherDay, tenantId: null })).toBe("23514");
    expect(await reject({ ...typed, priceDate: otherDay, instrumentId: null })).toBe("23514");
    expect(await reject({ ...shared, priceDate: otherDay, source: "manual" })).toBe("23514");
    expect(await reject({ ...shared, priceDate: otherDay, price: "-1" })).toBe("23514");
  });

  it("needs units for purchases, sales and splits, and a split moves no money", async () => {
    const { accountId, positionId } = await createPosition();
    const row = {
      tenantId,
      accountId,
      positionId,
      activityDate: "2026-07-01",
      currency: "USD",
      amount: "100",
      quantity: "2",
    };
    const reject = (changes: Partial<typeof activities.$inferInsert> & { type: string }) =>
      rejectionCode(connection.db.insert(activities).values({ ...row, ...changes }));
    expect(await reject({ type: "buy", quantity: null })).toBe("23514");
    expect(await reject({ type: "sell", quantity: "0" })).toBe("23514");
    expect(await reject({ type: "split", amount: "0", quantity: null })).toBe("23514");
    expect(await reject({ type: "split" })).toBe("23514");
    expect(await reject({ type: "split", amount: "0" })).toBeUndefined();
    expect(await reject({ type: "buy" })).toBeUndefined();
    // Dividends have no units.
    expect(await reject({ type: "dividend", quantity: null })).toBeUndefined();
  });

  it("a snapshot has an amount, units or both", async () => {
    const { positionId } = await createPosition();
    const row = { tenantId, positionId, currency: "USD" };
    const reject = (changes: Omit<typeof holdingsSnapshots.$inferInsert, keyof typeof row>) =>
      rejectionCode(connection.db.insert(holdingsSnapshots).values({ ...row, ...changes }));
    expect(await reject({ asOfDate: "2026-11-01" })).toBe("23514");
    expect(await reject({ asOfDate: "2026-11-02", quantity: "-1" })).toBe("23514");
    expect(await reject({ asOfDate: "2026-11-03", quantity: "10" })).toBeUndefined();
    expect(await reject({ asOfDate: "2026-11-04", quantity: "10", principalAmount: "500" })).toBeUndefined();
  });

  it("a price source needs a symbol and something held in units", async () => {
    const values = {
      tenantId,
      instrumentType: "stock",
      name: "Shares",
      currency: "USD",
      valuationMode: "market_price",
      symbol: "EXMP",
      priceSource: "example_source",
    };
    await connection.db.insert(instruments).values(values);
    for (const change of [{ symbol: null }, { valuationMode: "manual_price" }, { priceSource: "manual" }]) {
      expect(await rejectionCode(connection.db.insert(instruments).values({ ...values, ...change }))).toBe(
        "23514",
      );
    }
  });

  it("validates ownership shares", async () => {
    const { accountId } = await createPosition();
    const [member] = await connection.db
      .insert(householdMembers)
      .values({ tenantId, displayName: "Ana", userId })
      .returning();
    if (member === undefined) throw new Error("insert failed");
    expect(
      await rejectionCode(
        connection.db.insert(accountOwners).values({
          tenantId,
          accountId,
          householdMemberId: member.id,
          shareType: "percent",
          shareValue: "120",
        }),
      ),
    ).toBe("23514");
    await connection.db
      .insert(accountOwners)
      .values({ tenantId, accountId, householdMemberId: member.id, shareType: "percent", shareValue: "50" });
  });

  it("allows one balance snapshot per position and date", async () => {
    const { positionId } = await createPosition();
    const snapshot = {
      tenantId,
      positionId,
      asOfDate: "2026-11-16",
      principalAmount: "300000000",
      currency: "PYG",
    };
    await connection.db.insert(holdingsSnapshots).values(snapshot);
    expect(await rejectionCode(connection.db.insert(holdingsSnapshots).values(snapshot))).toBe("23505");
  });

  it("keeps retracted status markings in the history", async () => {
    const [bnf] = await connection.db
      .select()
      .from(institutions)
      .where(eq(institutions.packKey, "banco_nacional_de_fomento"));
    if (bnf === undefined) throw new Error("missing BNF");
    const [marking] = await connection.db
      .insert(institutionStatusEvents)
      .values({
        institutionId: bnf.id,
        tenantId,
        status: "intervened",
        effectiveDate: "2026-11-16",
        recordedBy: userId,
      })
      .returning();
    if (marking === undefined) throw new Error("insert failed");
    await connection.db
      .update(institutionStatusEvents)
      .set({ retractedAt: new Date(), retractedBy: userId })
      .where(eq(institutionStatusEvents.id, marking.id));
    expect(
      await rejectionCode(
        connection.db.insert(institutionStatusEvents).values({
          institutionId: bnf.id,
          tenantId,
          status: "intervened",
          effectiveDate: "2026-11-16",
          retractedBy: userId,
        }),
      ),
    ).toBe("23514");
  });

  it("makes the ledger append-only, except for explicit user-requested deletion", async () => {
    const { accountId, positionId } = await createPosition();
    const [activity] = await connection.db
      .insert(activities)
      .values({
        tenantId,
        accountId,
        positionId,
        type: "deposit",
        activityDate: "2026-07-01",
        amount: "100000000",
        currency: "PYG",
        createdBy: userId,
      })
      .returning();
    if (activity === undefined) throw new Error("insert failed");

    expect(
      await rejectionCode(
        connection.db.update(activities).set({ amount: "1" }).where(eq(activities.id, activity.id)),
      ),
    ).toBe("23001");
    expect(await rejectionCode(connection.db.delete(activities).where(eq(activities.id, activity.id)))).toBe(
      "23001",
    );

    // Corrections are reversing activities, at most one per original.
    const reversal = {
      tenantId,
      accountId,
      positionId,
      type: "withdrawal",
      activityDate: "2026-07-02",
      amount: "100000000",
      currency: "PYG",
      reversesActivityId: activity.id,
    } as const;
    await connection.db.insert(activities).values(reversal);
    expect(await rejectionCode(connection.db.insert(activities).values(reversal))).toBe("23505");

    // Account deletion requested by the user switches the guard off for one transaction only.
    await connection.db.transaction(async (transaction) => {
      await transaction.execute(sql`set local tego.allow_ledger_delete = 'on'`);
      await transaction.delete(activities).where(eq(activities.accountId, accountId));
    });
    const remaining = await connection.db
      .select()
      .from(activities)
      .where(eq(activities.accountId, accountId));
    expect(remaining).toEqual([]);
  });
});
