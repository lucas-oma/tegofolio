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
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance, recordBalance } from "../balances/balance-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { setManualRateInputSchema } from "../fx/fx-schemas";
import { setManualRate } from "../fx/fx-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createProductRepository } from "../products/product-repository";
import { setProductIssuer } from "../products/product-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createCoverageDetailRepository } from "./coverage-detail-repository";
import { setSecondaryMarketAcquisition } from "./coverage-detail-service";
import { coverageResponseSchema, toCoverageResponse, type CoverageResponse } from "./coverage-schemas";
import { getHouseholdCoverage, setOwnershipCategory } from "./coverage-service";
import { createCoverageDependencies } from "./create-coverage-dependencies";
import { listFailureCandidates, simulateInstitutionFailure } from "./failure-service";

/* Expected amounts come from the ADR-0027 §8 cases: the cap in Paraguay is ₲228,300,000. */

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

function setIssuer(context: TenantContext, positionId: string, issuerInstitutionId: string | null) {
  return setProductIssuer(
    context,
    { positionId, issuerInstitutionId },
    {
      products: createProductRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
      resolutions: createResolutionRepository(connection.db),
      asOf: AS_OF,
    },
  );
}

type Amounts = Pick<CoverageResponse["totals"][number], "covered" | "netted" | "uncovered">;
const plain = ({ covered, netted, uncovered }: Amounts) => [covered.amount, netted.amount, uncovered.amount];

describe("household coverage (ADR-0027)", () => {
  it("nets a loan and applies the cap per bank", async () => {
    const ana = await createHousehold("Ana");
    const first = await openAccount(ana, "First", await findInstitutionId("citibank"));
    const second = await openAccount(ana, "Second", await findInstitutionId("banco_do_brasil"));
    await add(ana, first, "time_deposit", "300000000");
    await add(ana, first, "liability", "50000000");
    await add(ana, second, "savings_account", "150000000");
    const coverage = await getCoverage(ana);
    expect(coverage.institutions.map(({ units }) => units.map(plain))).toEqual([
      [["228300000", "50000000", "21700000"]],
      [["150000000", "0", "0"]],
    ]);
    expect(coverage.institutions[0]?.units[0]).toMatchObject({
      cap: { amount: "228300000", currency: "PYG" },
      uncoveredByReason: [{ reason: "over_cap", amount: { amount: "21700000" } }],
    });
    expect(coverage.totals.map(plain)).toEqual([["378300000", "50000000", "21700000"]]);
    expect(coverage.schemes).toMatchObject([{ schemeId: "PY-FGD", effectiveFrom: "2026-07-01" }]);
    expect(coverage.schemes[0]?.rulesHash).toMatch(/^[0-9a-f]{64}$/);
    expect(coverage.undetermined).toEqual([]);

    const bruno = await createHousehold("Bruno");
    expect((await getCoverage(bruno)).institutions).toEqual([]);
  });

  it("covers the State's bank in full, and says a cooperative has no coverage", async () => {
    const carla = await createHousehold("Carla");
    const state = await openAccount(carla, "State", await findInstitutionId("banco_nacional_de_fomento"));
    await add(carla, state, "time_deposit", "500000000");
    const cooperative = await createInstitutionRepository(connection.db).createOwn(carla.tenantId, {
      name: "A cooperative",
      type: "cooperative",
      jurisdictionCode: "py",
    });
    await add(carla, await openAccount(carla, "Coop", cooperative.id), "cooperative_deposit", "100000000");
    await add(carla, await openAccount(carla, "Home", null), "cash", "7000000");
    const coverage = await getCoverage(carla);
    expect(
      coverage.institutions.map(({ name, isMember, units }) => [name, isMember, units.map(plain)]),
    ).toEqual([
      ["A cooperative", false, [["0", "0", "100000000"]]],
      ["Banco Nacional de Fomento", true, [["500000000", "0", "0"]]],
    ]);
    expect(coverage.institutions[1]?.units[0]?.cap).toBeNull();
    expect(coverage.outsideInstitutions).toEqual([{ amount: "7000000", currency: "PYG" }]);
  });

  it("splits a joint account and counts only the household's people", async () => {
    const diego = await createHousehold("Diego");
    const bankId = await findInstitutionId("citibank");
    const joint = await openAccount(diego, "Joint", bankId);
    const own = await openAccount(diego, "Own", bankId);
    await add(diego, joint, "time_deposit", "400000000");
    await add(diego, own, "savings_account", "100000000");
    const owners = createOwnerRepository(connection.db);
    await addAccountOwner(diego, { kind: "external", accountId: joint, name: "Sofía" }, owners);
    // Diego's half (200M) plus 100M of their own; Sofía's half is Sofía's business.
    const coverage = await getCoverage(diego);
    expect(coverage.totals.map(plain)).toEqual([["228300000", "0", "71700000"]]);
    expect(coverage.institutions[0]?.units).toHaveLength(1);
  });

  it("asks for a missing exchange rate, then converts at the latest one on or before the date", async () => {
    const elena = await createHousehold("Elena");
    const account = await openAccount(elena, "Dollars", await findInstitutionId("citibank"));
    const positionId = await add(elena, account, "time_deposit", "50000", "USD");
    expect(await getCoverage(elena)).toMatchObject({
      institutions: [],
      undetermined: [{ positionId, reason: "missing_fx_rate" }],
    });
    for (const [rateDate, rate] of [
      ["2026-12-20", "6060"],
      ["2026-12-30", "9999"],
    ]) {
      const input = setManualRateInputSchema.parse({ base: "USD", quote: "PYG", rateDate, rate });
      await setManualRate(elena, input, createFxRateRepository(connection.db));
    }
    const coverage = await getCoverage(elena);
    expect(coverage.totals.map(plain)).toEqual([["228300000", "0", "74700000"]]);
    expect(coverage.rates.map(({ rateDate }) => rateDate)).toEqual(["2026-12-20"]);
  });

  it("follows the issuer of a deposit held elsewhere, with the rest of the money there", async () => {
    const fabio = await createHousehold("Fabio");
    const issuerId = await findInstitutionId("citibank");
    const held = await openAccount(fabio, "Held", await findInstitutionId("banco_nacional_de_fomento"));
    const positionId = await add(fabio, held, "time_deposit", "300000000");
    await add(fabio, await openAccount(fabio, "Savings", issuerId), "savings_account", "10000000");
    expect((await getCoverage(fabio)).totals.map(plain)).toEqual([["310000000", "0", "0"]]);

    expect(await setIssuer(fabio, positionId, issuerId)).toEqual({ ok: true });
    const coverage = await getCoverage(fabio);
    expect(coverage.institutions.map(({ name }) => name)).toEqual(["Citibank N.A."]);
    expect(coverage.totals.map(plain)).toEqual([["228300000", "0", "81700000"]]);

    // Back to the institution that keeps it.
    expect(await setIssuer(fabio, positionId, null)).toEqual({ ok: true });
    expect((await getCoverage(fabio)).totals.map(plain)).toEqual([["310000000", "0", "0"]]);
  });

  it("takes the issuer when a product is added, only for deposits and bonds", async () => {
    const irma = await createHousehold("Irma");
    const issuerInstitutionId = await findInstitutionId("citibank");
    const accountId = await openAccount(irma, "At home", null);
    const base = { accountId, name: "Held", currency: "PYG", asOfDate: "2026-12-01", issuerInstitutionId };
    const dependencies = {
      accounts: createAccountRepository(connection.db),
      balances: createBalanceRepository(connection.db),
      institutions: createInstitutionRepository(connection.db),
    };
    const addHeld = (instrumentType: string) =>
      addBalance(
        irma,
        addBalanceInputSchema.parse({ ...base, instrumentType, principalAmount: "1000000" }),
        dependencies,
      );
    expect(await addHeld("investment_fund")).toEqual({ ok: false, error: { code: "invalid_request" } });
    expect((await addHeld("time_deposit")).ok).toBe(true);
    expect((await getCoverage(irma)).totals.map(plain)).toEqual([["1000000", "0", "0"]]);
  });

  it("refuses issuers and products of another household, and changes while the institution is failed", async () => {
    const jorge = await createHousehold("Jorge");
    const karen = await createHousehold("Karen");
    const issuerId = await findInstitutionId("citibank");
    const account = await openAccount(jorge, "Held", await findInstitutionId("banco_do_brasil"));
    const positionId = await add(jorge, account, "time_deposit", "1000000");
    const hers = await createInstitutionRepository(connection.db).createOwn(karen.tenantId, {
      name: "Hers",
      type: "bank",
      jurisdictionCode: "py",
    });
    expect(await setIssuer(karen, positionId, issuerId)).toMatchObject({
      error: { code: "position_not_found" },
    });
    expect(await setIssuer(jorge, positionId, hers.id)).toMatchObject({
      error: { code: "institution_not_found" },
    });
    expect(await setIssuer(jorge, positionId, issuerId)).toEqual({ ok: true });
    await connection.db.insert(institutionStatusEvents).values({
      tenantId: jorge.tenantId,
      institutionId: issuerId,
      status: "in_resolution",
      effectiveDate: "2026-12-10",
      source: {},
    });
    expect(await setIssuer(jorge, positionId, null)).toMatchObject({
      error: { code: "product_at_failed_institution" },
    });
  });

  it("offers the ownership categories of a bank whose deposit is kept at a broker", async () => {
    const lara = await createHousehold("Lara");
    const own = createInstitutionRepository(connection.db);
    const us = { jurisdictionCode: "us" } as const;
    const broker = await own.createOwn(lara.tenantId, { ...us, name: "A broker", type: "broker" });
    const bank = await own.createOwn(lara.tenantId, { ...us, name: "A bank", type: "bank" });
    const accountId = await openAccount(lara, "Brokerage", broker.id);
    const positionId = await add(lara, accountId, "time_deposit", "300000", "USD");
    const dependencies = createCoverageDependencies(connection.db, AS_OF);
    const choose = () =>
      setOwnershipCategory(lara, { accountId, ownershipCategory: "single_accounts" }, dependencies);
    expect(await choose()).toMatchObject({ error: { code: "invalid_request" } });
    expect(await setIssuer(lara, positionId, bank.id)).toEqual({ ok: true });
    expect(await choose()).toEqual({ ok: true });
    expect((await getCoverage(lara)).totals.map(plain)).toEqual([["250000", "0", "50000"]]);
  });

  it("needs an ownership category where the cap is set by category", async () => {
    const gina = await createHousehold("Gina");
    const bank = await createInstitutionRepository(connection.db).createOwn(gina.tenantId, {
      name: "A bank",
      type: "bank",
      jurisdictionCode: "us",
    });
    const accountId = await openAccount(gina, "Checking", bank.id);
    const positionId = await add(gina, accountId, "checking_account", "300000", "USD");
    expect((await getCoverage(gina)).undetermined).toEqual([
      { positionId, reason: "missing_ownership_category" },
    ]);
    const dependencies = createCoverageDependencies(connection.db, AS_OF);
    const set = (context: TenantContext, ownershipCategory: string) =>
      setOwnershipCategory(context, { accountId, ownershipCategory }, dependencies);
    expect(await set(gina, "made_up")).toEqual({ ok: false, error: { code: "invalid_request" } });
    expect(await set(await createHousehold("Hugo"), "single_accounts")).toEqual({
      ok: false,
      error: { code: "account_not_found" },
    });
    expect((await set(gina, "single_accounts")).ok).toBe(true);
    const coverage = await getCoverage(gina);
    expect(coverage.totals.map(plain)).toEqual([["250000", "0", "50000"]]);
    expect(coverage.schemes[0]?.unverifiedRules).toContain("cap");
  });

  it("doesn't guess before the scheme's data starts", async () => {
    const irma = await createHousehold("Irma");
    const account = await openAccount(irma, "Old", await findInstitutionId("citibank"));
    const positionId = await add(irma, account, "time_deposit", "1000000");
    expect(await getCoverage(irma, isoDate("2025-06-30"))).toMatchObject({
      institutions: [],
      undetermined: [{ positionId, reason: "missing_scheme_version" }],
    });
  });
});

async function simulate(context: TenantContext, institutionKey: string) {
  const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, AS_OF));
  if (!coverage.ok) throw new Error(coverage.error.code);
  return {
    names: listFailureCandidates(coverage.value).map(({ name }) => name),
    simulation: simulateInstitutionFailure(coverage.value, institutionKey),
  };
}

describe("overdue debts (ADR-0029)", () => {
  it("shows the worse result while it isn't confirmed that every debt is deducted", async () => {
    const nora = await createHousehold("Nora");
    const account = await openAccount(nora, "Bank", await findInstitutionId("citibank"));
    await add(nora, account, "time_deposit", "300000000");
    const loan = await add(nora, account, "liability", "50000000");
    const balances = createBalanceRepository(connection.db);
    const record = (overdueAmount: string) =>
      recordBalance(
        nora,
        { positionId: loan, asOfDate: "2026-12-10", principalAmount: "50000000", overdueAmount },
        balances,
      );
    expect(await record("50000001")).toEqual({ ok: false, error: { code: "overdue_exceeds_debt" } });
    expect((await record("2000000")).ok).toBe(true);
    const [unit] = (await getCoverage(nora)).institutions[0]?.units ?? [];
    if (!unit?.ifOnlyOverdueNetted) throw new Error("no alternative");
    expect(plain(unit)).toEqual(["228300000", "50000000", "21700000"]);
    expect(plain(unit.ifOnlyOverdueNetted)).toEqual(["228300000", "2000000", "69700000"]);
  });

  it("says nothing when the result wouldn't be worse", async () => {
    const olga = await createHousehold("Olga");
    const account = await openAccount(olga, "Bank", await findInstitutionId("citibank"));
    await add(olga, account, "time_deposit", "100000000");
    await add(olga, account, "liability", "50000000");
    const [unit] = (await getCoverage(olga)).institutions[0]?.units ?? [];
    expect(unit?.ifOnlyOverdueNetted).toBeNull();
  });
});

describe("what-if failure (ADR-0027 §5)", () => {
  it("says what the insurance would pay, by when, and what would be left to claim", async () => {
    const julia = await createHousehold("Julia");
    const bankId = await findInstitutionId("citibank");
    const account = await openAccount(julia, "Bank", bankId);
    const deposit = await add(julia, account, "time_deposit", "300000000");
    await add(julia, account, "liability", "50000000");
    const dollars = await add(julia, account, "savings_account", "10", "USD");
    const details = createCoverageDetailRepository(connection.db);
    const flag = { positionId: deposit, isSecondaryMarketAcquisition: true };
    const other = await createHousehold("Karen");
    expect(await setSecondaryMarketAcquisition(other, flag, details)).toEqual({
      ok: false,
      error: { code: "position_not_found" },
    });
    expect(await setSecondaryMarketAcquisition(julia, { ...flag, positionId: dollars }, details)).toEqual({
      ok: false,
      error: { code: "invalid_request" },
    });
    expect((await setSecondaryMarketAcquisition(julia, flag, details)).ok).toBe(true);

    const { names, simulation } = await simulate(julia, bankId);
    expect(names).toEqual(["Citibank N.A."]);
    const [outcome, ...others] = simulation?.outcomes ?? [];
    expect(others).toEqual([]);
    expect(
      [outcome?.insured, outcome?.netted, outcome?.claim].map((money) => money?.amount.toFixed()),
    ).toEqual(["228300000", "50000000", "21700000"]);
    expect(outcome?.insurance).toMatchObject({ deadline: "2027-01-08", extendedDeadline: "2027-01-23" });
    expect(simulation?.debts).toHaveLength(1);
    expect(simulation?.undetermined.map(({ positionId }) => positionId)).toEqual([dollars]);
    expect(simulation?.secondaryMarket.map(({ positionId }) => positionId)).toEqual([deposit]);
    expect((await simulate(other, bankId)).simulation).toBeUndefined();
  });

  it("promises nothing at an institution without insurance", async () => {
    const luis = await createHousehold("Luis");
    const cooperative = await createInstitutionRepository(connection.db).createOwn(luis.tenantId, {
      name: "A cooperative",
      type: "cooperative",
      jurisdictionCode: "py",
    });
    await add(luis, await openAccount(luis, "Coop", cooperative.id), "cooperative_deposit", "1000000");
    const { simulation } = await simulate(luis, cooperative.id);
    expect(simulation?.outcomes).toMatchObject([{ insurance: undefined, applied: undefined }]);
    expect(simulation?.outcomes[0]?.claim.amount.toFixed()).toBe("1000000");
  });

  it("keeps an issuer's failure apart from the failure of whoever holds its bonds", async () => {
    const maria = await createHousehold("Maria");
    const issuerId = await findInstitutionId("citibank");
    const holderId = await findInstitutionId("banco_do_brasil");
    const account = await openAccount(maria, "Held", holderId);
    await add(maria, account, "savings_account", "1000000");
    const bond = await add(maria, account, "bank_subordinated_bond", "5000000");
    expect(await setIssuer(maria, bond, issuerId)).toEqual({ ok: true });
    const ofIssuer = (await simulate(maria, issuerId)).simulation;
    const lost = [
      ...(ofIssuer?.outcomes ?? []).map(({ claim }) => claim),
      ...(ofIssuer?.heldElsewhere ?? []).map(({ value }) => value),
    ];
    expect(lost.map(({ amount }) => amount.toFixed())).toEqual(["5000000"]);
    const ofHolder = (await simulate(maria, holderId)).simulation;
    expect(ofHolder?.outcomes.map(({ insured }) => insured.amount.toFixed())).toEqual(["1000000"]);
    expect(ofHolder?.outcomes.map(({ claim }) => claim.amount.toFixed())).toEqual(["0"]);
  });
});
