// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  institutions,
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
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createResolutionRepository } from "./resolution-repository";
import { markInstitutionStatusInputSchema } from "./resolution-schemas";
import { markInstitutionStatus, retractInstitutionStatus } from "./resolution-service";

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

async function mark(context: TenantContext, input: Record<string, unknown>) {
  return markInstitutionStatus(
    context,
    markInstitutionStatusInputSchema.parse({
      status: "in_resolution",
      effectiveDate: "2026-11-03",
      ...input,
    }),
    {
      institutions: createInstitutionRepository(connection.db),
      resolutions: createResolutionRepository(connection.db),
      asOf: AS_OF,
    },
  );
}

const resolutionsOf = (context: TenantContext, asOf = AS_OF) =>
  createResolutionRepository(connection.db).listResolutions(context.tenantId, asOf);

describe("marking a failure (ADR-0028 §2)", () => {
  it("counts only for the household, with its acquirer and rates, until it's undone", async () => {
    const ana = await createHousehold("Ana");
    const beto = await createHousehold("Beto");
    const bank = await findInstitutionId("citibank");
    const acquirer = await findInstitutionId("banco_nacional_de_fomento");
    const marked = await mark(ana, {
      institutionId: bank,
      acquirerInstitutionId: acquirer,
      exchangeRates: [{ base: "USD", quote: "PYG", rate: "7300" }],
    });
    if (!marked.ok) throw new Error(marked.error.code);
    expect(await resolutionsOf(ana)).toEqual([
      {
        eventId: marked.value.eventId,
        institutionId: bank,
        resolutionDate: "2026-11-03",
        isOfficial: false,
        acquirerInstitutionId: acquirer,
        exchangeRates: [expect.objectContaining({ base: "USD", quote: "PYG" })],
      },
    ]);
    expect(await resolutionsOf(ana, isoDate("2026-11-02"))).toEqual([]);
    expect(await resolutionsOf(beto)).toEqual([]);
    const [row] = await connection.db.select().from(institutions).where(eq(institutions.id, bank));
    expect(row?.status).toBe("active");

    const resolutions = createResolutionRepository(connection.db);
    const { eventId } = marked.value;
    expect(await retractInstitutionStatus(beto, eventId, resolutions)).toEqual({
      ok: false,
      error: { code: "not_found" },
    });
    expect((await retractInstitutionStatus(ana, eventId, resolutions)).ok).toBe(true);
    expect(await resolutionsOf(ana)).toEqual([]);
    const [kept] = await connection.db
      .select()
      .from(institutionStatusEvents)
      .where(eq(institutionStatusEvents.id, eventId));
    expect(kept?.retractedBy).toBe(ana.userId);
  });

  it("rejects future dates, repeats, strangers' institutions and an acquirer that is the same one", async () => {
    const ana = await createHousehold("Ana");
    const beto = await createHousehold("Beto");
    const institutionId = await findInstitutionId("citibank");
    const own = await createInstitutionRepository(connection.db).createOwn(beto.tenantId, {
      name: "Beto's",
      type: "cooperative",
      jurisdictionCode: "py",
    });
    const codeOf = async (input: Record<string, unknown>) => {
      const result = await mark(ana, input);
      return result.ok ? "ok" : result.error.code;
    };
    expect(await codeOf({ institutionId, effectiveDate: "2026-11-21" })).toBe("status_in_future");
    expect(await codeOf({ institutionId: own.id })).toBe("institution_not_found");
    expect(await codeOf({ institutionId, acquirerInstitutionId: own.id })).toBe("institution_not_found");
    expect(await codeOf({ institutionId, acquirerInstitutionId: institutionId })).toBe("invalid_request");
    expect(await codeOf({ institutionId })).toBe("ok");
    expect(await codeOf({ institutionId })).toBe("status_already_marked");
    const parse = (extra: object) =>
      markInstitutionStatusInputSchema.safeParse({ institutionId, effectiveDate: "2026-11-03", ...extra });
    const usd = { base: "USD", quote: "PYG", rate: "7300" };
    expect(parse({ status: "intervened", exchangeRates: [usd] }).success).toBe(false);
    expect(parse({ status: "in_resolution", exchangeRates: [usd, usd] }).success).toBe(false);
    expect(parse({ status: "in_resolution", exchangeRates: [{ ...usd, rate: "0.0" }] }).success).toBe(false);
  });

  it("follows an official failure for everyone, unless a household disagrees", async () => {
    const ana = await createHousehold("Ana");
    const beto = await createHousehold("Beto");
    const institutionId = await findInstitutionId("banco_nacional_de_fomento");
    const recorded = await recordOfficialStatus(connection.db, {
      jurisdictionCode: "py",
      packKey: "banco_nacional_de_fomento",
      status: "in_resolution",
      effectiveDate: isoDate("2026-11-03"),
      sourceUrl: "https://example.org/resolution",
      acquirerPackKey: "citibank",
      asOf: AS_OF,
    });
    if (!("eventId" in recorded)) throw new Error(recorded.outcome);
    expect(await resolutionsOf(ana)).toMatchObject([
      { institutionId, isOfficial: true, acquirerInstitutionId: await findInstitutionId("citibank") },
    ]);
    expect((await mark(beto, { institutionId, status: "active" })).ok).toBe(true);
    expect(await resolutionsOf(beto)).toEqual([]);
    expect(await resolutionsOf(ana)).toHaveLength(1);

    await retractOfficialStatus(connection.db, { eventId: recorded.eventId, asOf: AS_OF });
    expect(await resolutionsOf(ana)).toEqual([]);
  });
});
