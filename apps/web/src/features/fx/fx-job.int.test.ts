// SPDX-License-Identifier: AGPL-3.0-only
import {
  Decimal,
  err,
  ok,
  parseCurrencyCode,
  parseEntityId,
  parseIsoDate,
  type CurrencyCode,
  type IsoDate,
} from "@tego/core";
import {
  accounts,
  createDatabaseConnection,
  fxRates,
  instruments,
  positions,
  tenants,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations } from "@tego/db/tooling";
import { type FxProvider } from "@tego/providers";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createFxBatch, type OfficialFxSource } from "./fx-job";
import { createFxRateRepository, type FxRateRepository } from "./fx-rate-repository";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let repository: FxRateRepository;

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

function c(code: string): CurrencyCode {
  const parsed = parseCurrencyCode(code);
  if (!parsed.ok) throw new Error(code);
  return parsed.value;
}

const source: OfficialFxSource = {
  quoteCurrency: "PYG",
  providerId: "frankfurter_bcp",
  upstream: "BCP",
  baseCurrencies: ["USD", "EUR"],
};

/** A provider answering from a table of published rates, and the ranges it was asked for. */
function fakeProvider(
  published: Record<string, Record<string, string>>,
  down: readonly string[] = [],
  asked: string[] = [],
): FxProvider {
  return {
    id: "frankfurter_bcp",
    kind: "fx",
    fetchRates: ({ base, quotes, from, to }) => {
      asked.push(`${base} ${from} ${to}`);
      if (down.includes(base))
        return Promise.resolve(err({ code: "unavailable", providerId: "frankfurter_bcp", message: "down" }));
      return Promise.resolve(
        ok(
          Object.entries(published[base] ?? {})
            .filter(([day]) => day >= from && day <= to)
            .map(([day, value]) => ({
              base,
              quote: quotes[0] ?? c("PYG"),
              date: d(day),
              value: new Decimal(value),
              source: "frankfurter_bcp",
            })),
        ),
      );
    },
  };
}

const run = (provider: FxProvider, asOf: string) =>
  createFxBatch({ sources: [source], providerFor: () => provider, fxRates: repository })({
    asOf: d(asOf),
    batchSize: 50,
  });

async function storedRates() {
  return connection.db
    .select({ base: fxRates.base, rateDate: fxRates.rateDate, rate: fxRates.rate, origin: fxRates.origin })
    .from(fxRates);
}

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 2,
  });
  await runMigrations(connection.db);
  repository = createFxRateRepository(connection.db);
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

describe("official FX job (ADR-0022)", () => {
  const published = { USD: { "2026-11-06": "6480.35" }, EUR: { "2026-11-06": "6870.9" } };

  it("saves each base currency's rate with the date the source reports, once", async () => {
    // Saturday 8 November: the last publication is Friday's.
    expect(await run(fakeProvider(published), "2026-11-08")).toEqual({
      processedCount: 2,
      failedCount: 0,
      isDone: true,
    });
    expect(await run(fakeProvider(published), "2026-11-09")).toEqual({
      processedCount: 2,
      failedCount: 0,
      isDone: true,
    });
    const rows = await storedRates();
    expect(rows).toHaveLength(2);
    expect(rows.find(({ base }) => base === "USD")).toMatchObject({
      rateDate: "2026-11-06",
      rate: "6480.3500000000",
      origin: "provider",
    });
  });

  it("updates a corrected publication and keeps going when one currency fails", async () => {
    const corrected = { USD: { "2026-11-06": "6481" }, EUR: {} };
    expect(await run(fakeProvider(corrected, ["EUR"]), "2026-11-09")).toEqual({
      processedCount: 1,
      failedCount: 1,
      isDone: true,
    });
    const rows = await storedRates();
    expect(rows.find(({ base }) => base === "USD")?.rate).toBe("6481.0000000000");
    expect(rows.find(({ base }) => base === "EUR")?.rate).toBe("6870.9000000000");
  });

  it("is what households see, unless they entered their own rate for that day", async () => {
    const tenantId = parseEntityId("tenant", uuidv7());
    if (!tenantId.ok) throw new Error("id");
    await connection.db
      .insert(tenants)
      .values({ id: tenantId.value, name: "Ana", slug: "ana", createdAt: new Date() });
    expect(await repository.findLatestRate(tenantId.value, c("USD"), c("PYG"))).toMatchObject({
      origin: "provider",
      source: "frankfurter_bcp",
      rate: "6481.0000000000",
    });
    await repository.setManualRate(tenantId.value, {
      base: c("USD"),
      quote: c("PYG"),
      rateDate: d("2026-11-06"),
      rate: "6500",
    });
    expect(await repository.findLatestRate(tenantId.value, c("USD"), c("PYG"))).toMatchObject({
      origin: "manual",
    });
    await run(fakeProvider({ USD: { "2026-11-09": "6490" }, EUR: {} }), "2026-11-09");
    expect(await repository.findLatestRate(tenantId.value, c("USD"), c("PYG"))).toMatchObject({
      origin: "provider",
      rateDate: "2026-11-09",
    });
  });

  it("fills the days it didn't run, and goes back once to the year a currency was first held", async () => {
    await connection.db.delete(fxRates);
    const published = {
      USD: { "2023-12-29": "7200", "2024-01-02": "7270", "2025-06-02": "7980", "2026-12-01": "6100" },
      EUR: { "2026-12-01": "7000" },
    };
    await run(fakeProvider({ USD: { "2026-11-06": "6480" }, EUR: {} }), "2026-11-08");
    expect(await storedRates()).toHaveLength(1);

    const tenantId = parseEntityId("tenant", uuidv7());
    if (!tenantId.ok) throw new Error("id");
    const tenant = { id: tenantId.value };
    await connection.db
      .insert(tenants)
      .values({ ...tenant, name: "Eva", slug: "eva", createdAt: new Date() });
    const held = { tenantId: tenant.id, accountId: uuidv7(), instrumentId: uuidv7() };
    await connection.db
      .insert(accounts)
      .values({ id: held.accountId, tenantId: tenant.id, name: "Home", kind: "other" });
    await connection.db.insert(instruments).values({
      id: held.instrumentId,
      tenantId: tenant.id,
      instrumentType: "cash",
      name: "Dollars",
      currency: "USD",
      valuationMode: "manual_price",
    });
    await connection.db.insert(positions).values({ ...held, openedOn: "2024-05-10" });

    const asked: string[] = [];
    await run(fakeProvider(published, [], asked), "2026-12-02");
    // The year, never the day it was opened.
    expect(asked.filter((range) => range.startsWith("USD"))).toEqual([
      "USD 2023-12-22 2026-11-06",
      "USD 2026-11-06 2026-12-02",
    ]);
    const days = (await storedRates()).filter(({ base }) => base === "USD").map(({ rateDate }) => rateDate);
    expect(days.sort()).toEqual(["2023-12-29", "2024-01-02", "2025-06-02", "2026-11-06", "2026-12-01"]);

    asked.length = 0;
    await run(fakeProvider(published, [], asked), "2026-12-03");
    expect(asked.filter((range) => range.startsWith("USD"))).toEqual(["USD 2026-12-01 2026-12-03"]);
  });
});
