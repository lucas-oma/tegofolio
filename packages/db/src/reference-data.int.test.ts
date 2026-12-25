// SPDX-License-Identifier: AGPL-3.0-only
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseConnection, type DatabaseConnection } from "./database";
import { loadInsuranceRules } from "./load-insurance-rules";
import { runMigrations } from "./run-migrations";
import { insuranceSchemeVersions, jurisdictions, parameterValues } from "./schema";
import { seedReferenceData } from "./seed-reference-data";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 2,
  });
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

describe("migrations and reference data", () => {
  it("migrate an empty database and are safe to re-run", async () => {
    await runMigrations(connection.db);
    await runMigrations(connection.db);
    const tables = await connection.db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual(
      expect.arrayContaining([
        "insurance_scheme_overrides",
        "insurance_scheme_versions",
        "insurance_schemes",
        "jurisdictions",
        "parameter_values",
      ]),
    );
  });

  it("seeds every pack idempotently", async () => {
    const loaded = await loadJurisdictionRegistry({});
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));

    const first = await seedReferenceData(connection.db, loaded.value);
    const versionsAfterFirst = await connection.db.select().from(insuranceSchemeVersions);
    const second = await seedReferenceData(connection.db, loaded.value);
    const versionsAfterSecond = await connection.db.select().from(insuranceSchemeVersions);

    expect(first).toEqual(second);
    expect(first.jurisdictionCount).toBe(2);
    expect(versionsAfterSecond).toHaveLength(versionsAfterFirst.length);
    expect(versionsAfterSecond.map((row) => [row.id, row.rulesHash]).sort()).toEqual(
      versionsAfterFirst.map((row) => [row.id, row.rulesHash]).sort(),
    );
  });

  it("stores money exactly and dates as calendar dates", async () => {
    const [value] = await connection.db
      .select()
      .from(parameterValues)
      .where(
        and(eq(parameterValues.seriesId, "minimum_wage_py"), eq(parameterValues.effectiveFrom, "2026-07-01")),
      );
    expect(value?.amount).toBe("3044000.0000000000");
    expect(value?.currency).toBe("PYG");
    expect(value?.effectiveFrom).toBe("2026-07-01");

    const [version] = await connection.db
      .select()
      .from(insuranceSchemeVersions)
      .where(
        and(
          eq(insuranceSchemeVersions.schemeId, "PY-FGD"),
          eq(insuranceSchemeVersions.effectiveFrom, "2026-07-01"),
        ),
      );
    expect(version?.rules).toMatchObject({
      cap: {
        type: "parameter_multiple",
        multiplier: "75",
        parameterSeriesId: "minimum_wage_py",
        currency: "PYG",
      },
      debtNetting: "all",
      coveredBase: "principal_plus_accrued",
    });
  });

  it("enforces constraints in the database itself", async () => {
    await expect(
      connection.db.insert(jurisdictions).values({
        code: "XX1",
        currency: "usd",
        defaultLocale: "en",
        packVersion: "0.0.0",
        status: "draft",
      }),
    ).rejects.toThrow();
    await expect(
      connection.db.insert(parameterValues).values({
        seriesId: "bad_range",
        jurisdictionCode: "py",
        effectiveFrom: "2026-07-01",
        effectiveTo: "2026-06-30",
        amount: "1",
        currency: "PYG",
        source: {},
      }),
    ).rejects.toThrow();
  });

  it("reads the seeded schemes back exactly as the packs define them", async () => {
    const loaded = await loadJurisdictionRegistry({});
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    await seedReferenceData(connection.db, loaded.value);

    const rules = await loadInsuranceRules(connection.db);
    const byId = <Item extends { readonly id: string }>(items: readonly Item[]) =>
      [...items].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(rules.schemes.map(({ scheme }) => scheme)).toEqual(
      byId(loaded.value.flatMap(({ schemes }) => schemes)),
    );
    expect(byId(rules.parameterSeries).map(({ id, values }) => ({ id, values }))).toEqual(
      byId(loaded.value.flatMap(({ parameterSeries }) => parameterSeries)).map(({ id, values }) => ({
        id,
        values,
      })),
    );
    for (const { scheme, rulesHashByEffectiveFrom } of rules.schemes) {
      expect([...rulesHashByEffectiveFrom.keys()]).toEqual(
        scheme.versions.map(({ effectiveFrom }) => effectiveFrom),
      );
    }
  });
});
