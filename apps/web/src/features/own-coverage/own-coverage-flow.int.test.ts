// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type IsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  institutions,
  householdSchemes,
  tenants,
  users,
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
import { addAccountOwner } from "../accounts/owner-service";
import { createAlertRepository } from "../alerts/alert-repository";
import { refreshAlerts } from "../alerts/alert-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { setManualRateInputSchema } from "../fx/fx-schemas";
import { setManualRate } from "../fx/fx-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createCoverageRepository } from "../insurance-coverage/coverage-repository";
import {
  coverageResponseSchema,
  toCoverageResponse,
  type CoverageResponse,
} from "../insurance-coverage/coverage-schemas";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { simulateInstitutionFailure } from "../insurance-coverage/failure-service";
import { createOwnCoverageRepository } from "./own-coverage-repository";
import { ownCoverageInputSchema } from "./own-coverage-schemas";
import { addOwnCoverage, endOwnCoverage, removeOwnCoverage, updateOwnCoverage } from "./own-coverage-service";

/* The ADR-0030 §6 cases: the cap in Paraguay is ₲228,300,000. All own-coverage figures are made up. */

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

async function getCoverage(context: TenantContext, asOf = AS_OF): Promise<CoverageResponse> {
  const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, asOf));
  if (!coverage.ok) throw new Error(coverage.error.code);
  // Every answer must match the public API's schema.
  return coverageResponseSchema.parse(toCoverageResponse(coverage.value));
}

const repository = () => createOwnCoverageRepository(connection.db);
const dependencies = () => ({
  ownCoverages: repository(),
  coverage: createCoverageRepository(connection.db),
});
const toInput = (fields: Record<string, unknown>) =>
  ownCoverageInputSchema.parse({
    name: "Private policy",
    currency: "PYG",
    limit: "50000000",
    coveredPercent: "100",
    scope: "per_person_per_institution",
    coversInterest: true,
    instrumentTypes: ["savings_account", "checking_account", "time_deposit"],
    effectiveFrom: "2026-01-01",
    institutionIds: [],
    accountIds: [],
    ...fields,
  });
async function define(context: TenantContext, fields: Record<string, unknown>): Promise<string> {
  const added = await addOwnCoverage(context, toInput(fields), dependencies());
  if (!added.ok) throw new Error(added.error.code);
  return added.value.ownCoverageId;
}

/** `[official, own, covered by neither]` per person and institution. */
const split = (coverage: CoverageResponse) =>
  coverage.institutions.flatMap(({ units }) =>
    units.map(({ covered, own }) => [covered.amount, own.covered.amount, own.uncovered.amount]),
  );

async function setUp(name: string) {
  const context = await createHousehold(name);
  const bank = await findInstitutionId("citibank");
  const account = await openAccount(context, "Main", bank);
  return { context, bank, account };
}

describe("a household's own coverage (ADR-0030)", () => {
  it("covers what official coverage leaves, without changing it", async () => {
    const { context, bank, account } = await setUp("Ana");
    await add(context, account, "time_deposit", "300000000");
    const before = await getCoverage(context);
    expect(split(before)).toEqual([["228300000", "0", "71700000"]]);

    const id = await define(context, { institutionIds: [bank], guarantorName: "Insurer", note: "Policy 7" });
    const after = await getCoverage(context);
    expect(split(after)).toEqual([["228300000", "50000000", "21700000"]]);
    expect(after.totals).toEqual([
      { ...before.totals[0], ownCovered: { amount: "50000000", currency: "PYG" } },
    ]);
    expect(after.schemes).toEqual(before.schemes);

    const change = (fields: Record<string, unknown>) =>
      updateOwnCoverage(context, id, toInput({ institutionIds: [bank], ...fields }), dependencies());
    await change({ limit: "100000000" });
    expect(split(await getCoverage(context))).toEqual([["228300000", "71700000", "0"]]);
    await change({ limit: "100000000", coveredPercent: "50" });
    expect(split(await getCoverage(context))).toEqual([["228300000", "35850000", "35850000"]]);
    await change({ limit: null });
    expect(split(await getCoverage(context))).toEqual([["228300000", "71700000", "0"]]);
    await change({ instrumentTypes: ["savings_account"] });
    expect(split(await getCoverage(context))).toEqual([["228300000", "0", "71700000"]]);

    expect((await removeOwnCoverage(context, id, repository())).ok).toBe(true);
    expect(await getCoverage(context)).toEqual(before);
  });

  it("keeps what was typed, checked by the packs' own schema", async () => {
    const { context, bank, account } = await setUp("Beto");
    const id = await define(context, {
      guarantorInstitutionId: bank,
      accountIds: [account],
      limit: "1000.50",
      currency: "USD",
      coveredPercent: "87.5",
      scope: "per_account",
      coversInterest: false,
      effectiveTo: "2027-01-31",
      note: "Policy 7",
    });
    const [stored] = await repository().listOwnCoverages(context.tenantId);
    expect(stored).toMatchObject({
      id,
      guarantorInstitutionId: bank,
      currency: "USD",
      effectiveTo: "2027-01-31",
      note: "Policy 7",
      institutionIds: [],
      accountIds: [account],
      version: { scope: "per_account", coveredBase: "principal_only", debtNetting: "none" },
    });
    expect(stored?.version.coinsurance?.ratio.toString()).toBe("0.875");
    const cap = stored?.version.cap;
    expect(cap?.type === "fixed" ? cap.amount.amount.toString() : undefined).toBe("1000.5");
  });

  it("reaches only the account it's assigned to", async () => {
    const { context, bank, account } = await setUp("Carla");
    const other = await openAccount(context, "Other", bank);
    await add(context, account, "time_deposit", "300000000");
    await add(context, other, "time_deposit", "100000000");
    // 171.7M is left out, in proportion: 128.775M in the first account and 42.925M in the second.
    await define(context, { accountIds: [other], limit: null });
    expect(split(await getCoverage(context))).toEqual([["228300000", "42925000", "128775000"]]);
  });

  it("limits each co-owner, and counts only the household's", async () => {
    const { context, bank, account } = await setUp("Diego");
    const owners = createOwnerRepository(connection.db);
    const added = await addAccountOwner(
      context,
      { kind: "external", accountId: account, name: "Elsa" },
      owners,
    );
    if (!added.ok) throw new Error(added.error.code);
    await add(context, account, "time_deposit", "600000000");
    const id = await define(context, { institutionIds: [bank] });
    expect(split(await getCoverage(context))).toEqual([["228300000", "50000000", "21700000"]]);
    // One limit for the account: Diego and Elsa share it.
    const perAccount = toInput({ institutionIds: [bank], scope: "per_account" });
    await updateOwnCoverage(context, id, perAccount, dependencies());
    expect(split(await getCoverage(context))).toEqual([["228300000", "25000000", "46700000"]]);
  });

  it("asks for the rate of a limit in another currency", async () => {
    const { context, bank, account } = await setUp("Fede");
    const deposit = await add(context, account, "time_deposit", "300000000");
    await define(context, { institutionIds: [bank], currency: "USD", limit: "1000" });
    const without = await getCoverage(context);
    expect(split(without)).toEqual([["228300000", "0", "71700000"]]);
    expect(without.ownUndeterminedPositionIds).toEqual([deposit]);
    expect(without.undetermined).toEqual([]);

    await setManualRate(
      context,
      setManualRateInputSchema.parse({ base: "USD", quote: "PYG", rate: "7000", rateDate: "2026-12-20" }),
      createFxRateRepository(connection.db),
    );
    const coverage = await getCoverage(context);
    expect(coverage.ownUndeterminedPositionIds).toEqual([]);
    expect(coverage.rates).toHaveLength(1);
    const own = Number(split(coverage)[0]?.[1]);
    expect(Math.abs(own - 7_000_000)).toBeLessThan(100);
  });

  it("applies between its dates, and can be ended", async () => {
    const { context, bank, account } = await setUp("Gina");
    await add(context, account, "time_deposit", "300000000");
    const id = await define(context, { institutionIds: [bank], effectiveFrom: "2026-12-24" });
    const ownAt = async (date: string) => split(await getCoverage(context, isoDate(date)))[0]?.[1];
    expect(await ownAt("2026-12-23")).toBe("0");
    expect(await ownAt("2026-12-24")).toBe("50000000");
    const end = (effectiveTo: string) =>
      endOwnCoverage(context, { ownCoverageId: id, effectiveTo }, repository());
    expect(await end("2026-12-23")).toEqual({ ok: false, error: { code: "ends_before_start" } });
    expect((await end("2026-12-25")).ok).toBe(true);
    expect(await ownAt("2026-12-25")).toBe("50000000");
    expect(await ownAt("2026-12-26")).toBe("0");
  });

  it("applies two in the order they were added", async () => {
    const { context, bank, account } = await setUp("Hugo");
    await add(context, account, "time_deposit", "300000000");
    await define(context, { institutionIds: [bank], name: "First" });
    await define(context, { institutionIds: [bank], name: "Second" });
    const [unit] = (await getCoverage(context)).institutions[0]?.units ?? [];
    expect(unit?.own.lines.map(({ name, amount }) => [name, amount.amount])).toEqual([
      ["First", "50000000"],
      ["Second", "21700000"],
    ]);
  });

  it("applies to the whole amount when no official scheme is known, which stays unknown", async () => {
    const { context, bank, account } = await setUp("Iris");
    await add(context, account, "time_deposit", "300000000");
    await define(context, { institutionIds: [bank], effectiveFrom: "1990-01-01" });
    // No stored rules reach this date.
    const coverage = await getCoverage(context, isoDate("1995-01-01"));
    expect(coverage.institutions).toEqual([]);
    expect(coverage.undetermined.map(({ reason }) => reason)).toEqual(["missing_scheme_version"]);
    expect(coverage.ownOnly).toMatchObject([
      {
        institutionKey: bank,
        total: { amount: "300000000" },
        own: { covered: { amount: "50000000" }, uncovered: { amount: "250000000" } },
      },
    ]);
  });

  it("belongs to one household, and uses only its accounts", async () => {
    const { context: julia, bank, account } = await setUp("Julia");
    const { context: kevin, account: other } = await setUp("Kevin");
    await add(julia, account, "time_deposit", "300000000");
    await add(kevin, other, "time_deposit", "300000000");
    const id = await define(julia, { institutionIds: [bank] });
    expect(split(await getCoverage(kevin))).toEqual([["228300000", "0", "71700000"]]);

    const input = toInput({ institutionIds: [bank] });
    const notFound = { ok: false, error: { code: "not_found" } };
    expect(await updateOwnCoverage(kevin, id, input, dependencies())).toEqual(notFound);
    expect(await removeOwnCoverage(kevin, id, repository())).toEqual(notFound);
    const end = { ownCoverageId: id, effectiveTo: "2026-12-31" };
    expect(await endOwnCoverage(kevin, end, repository())).toEqual(notFound);
    expect(await addOwnCoverage(kevin, toInput({ accountIds: [account] }), dependencies())).toEqual({
      ok: false,
      error: { code: "account_not_found" },
    });
    expect(split(await getCoverage(julia))).toEqual([["228300000", "50000000", "21700000"]]);
  });

  it("shows in the simulation and the alert, which stays open", async () => {
    const { context, bank, account } = await setUp("Lara");
    await add(context, account, "time_deposit", "300000000");
    await define(context, { institutionIds: [bank], limit: null, guarantorInstitutionId: bank });
    const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, AS_OF));
    if (!coverage.ok) throw new Error(coverage.error.code);
    const [outcome] = simulateInstitutionFailure(coverage.value, bank)?.outcomes ?? [];
    expect(outcome?.claim.amount.toString()).toBe("71700000");
    const own = outcome?.coverage.units[0]?.own;
    expect(own?.covered.amount.toString()).toBe("71700000");
    expect(own?.lines[0]?.isGuaranteedByItself).toBe(true);

    const pyg = parseCurrencyCode("PYG");
    if (!pyg.ok) throw new Error("PYG");
    const alerts = createAlertRepository(connection.db);
    await refreshAlerts(context, {
      ...createCoverageDependencies(connection.db, AS_OF),
      alerts,
      baseCurrency: pyg.value,
    });
    const open = await alerts.listAlerts(context.tenantId, { isResolved: false, limit: 10 });
    expect(open.find(({ rule }) => rule === "over_cap")?.details).toEqual({
      amount: { amount: "71700000", currency: "PYG" },
      ownCovered: { amount: "71700000", currency: "PYG" },
    });
  });

  it("refuses rules it couldn't read back", async () => {
    const { context, bank } = await setUp("Mora");
    const id = await define(context, { institutionIds: [bank] });
    await connection.db.update(householdSchemes).set({ rules: {} }).where(eq(householdSchemes.id, id));
    await expect(repository().listOwnCoverages(context.tenantId)).rejects.toThrow();
    await connection.db.delete(householdSchemes).where(eq(householdSchemes.id, id));
  });
});
