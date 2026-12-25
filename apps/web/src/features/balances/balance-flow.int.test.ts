// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, parseEntityId, parseIsoDate, type CurrencyCode } from "@tego/core";
import { createDatabaseConnection, institutions, tenants, users, type DatabaseConnection } from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount, listAccounts } from "../accounts/account-service";
import { createOwnerRepository } from "../accounts/owner-repository";
import { addAccountOwner, removeAccountOwner } from "../accounts/owner-service";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { setManualRateInputSchema } from "../fx/fx-schemas";
import { setManualRate } from "../fx/fx-service";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { addInstitution, listInstitutions } from "../institutions/institution-service";
import { createCoverageDetailRepository } from "../insurance-coverage/coverage-detail-repository";
import { setDepositorExclusions, setDepositPurpose } from "../insurance-coverage/coverage-detail-service";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { getNetWorth } from "../net-worth/net-worth-service";
import { createBalanceRepository } from "./balance-repository";
import { addBalanceInputSchema } from "./balance-schemas";
import { addBalance, recordBalance } from "./balance-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let repositories: {
  accounts: ReturnType<typeof createAccountRepository>;
  institutions: ReturnType<typeof createInstitutionRepository>;
  balances: ReturnType<typeof createBalanceRepository>;
  fxRates: ReturnType<typeof createFxRateRepository>;
  owners: ReturnType<typeof createOwnerRepository>;
  coverageDetails: ReturnType<typeof createCoverageDetailRepository>;
};
let ana: TenantContext;
let bruno: TenantContext;
let bnfId: string;

async function netWorthOf(context: TenantContext) {
  const asOf = parseIsoDate("2026-11-16");
  if (!asOf.ok) throw new Error("date");
  const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, asOf.value));
  if (!coverage.ok) return coverage;
  return getNetWorth(context, coverage.value, { baseCurrency: pyg(), fxRates: repositories.fxRates });
}

function pyg(): CurrencyCode {
  const parsed = parseCurrencyCode("PYG");
  if (!parsed.ok) throw new Error("PYG");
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
  repositories = {
    accounts: createAccountRepository(connection.db),
    institutions: createInstitutionRepository(connection.db),
    balances: createBalanceRepository(connection.db),
    fxRates: createFxRateRepository(connection.db),
    owners: createOwnerRepository(connection.db),
    coverageDetails: createCoverageDetailRepository(connection.db),
  };
  ana = await createHousehold("Ana");
  bruno = await createHousehold("Bruno");
  const [bnf] = await connection.db
    .select()
    .from(institutions)
    .where(eq(institutions.packKey, "banco_nacional_de_fomento"));
  if (bnf === undefined) throw new Error("BNF not seeded");
  bnfId = bnf.id;
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

describe("balances-only flow", () => {
  it("adds balances with local product names and computes net worth in the base currency", async () => {
    const account = await createAccount(
      ana,
      { name: "BNF", kind: "bank", institutionId: bnfId },
      repositories,
    );
    if (!account.ok) throw new Error(account.error.code);
    const accountId = account.value.accountId;

    const cda = await addBalance(
      ana,
      addBalanceInputSchema.parse({
        accountId,
        instrumentType: "time_deposit",
        aliasKey: "cda",
        name: "CDA 360 días",
        currency: "PYG",
        asOfDate: "2026-11-16",
        principalAmount: "300000000",
        accruedInterestAmount: "8000000",
        maturityDate: "2027-07-01",
        annualRatePercent: "9.5",
      }),
      repositories,
    );
    expect(cda.ok).toBe(true);
    await addBalance(
      ana,
      addBalanceInputSchema.parse({
        accountId,
        instrumentType: "savings_account",
        aliasKey: "caja_de_ahorro",
        name: "Caja de ahorro USD",
        currency: "USD",
        asOfDate: "2026-11-16",
        principalAmount: "50000",
      }),
      repositories,
    );

    // No USD rate yet: Tego refuses to guess.
    const withoutRate = await netWorthOf(ana);
    expect(withoutRate).toEqual({
      ok: false,
      error: { code: "missing_fx_rate", details: { currencies: ["USD"] } },
    });

    await setManualRate(
      ana,
      setManualRateInputSchema.parse({ base: "USD", quote: "PYG", rateDate: "2026-11-16", rate: "6060.86" }),
      repositories.fxRates,
    );
    const netWorth = await netWorthOf(ana);
    if (!netWorth.ok) throw new Error(netWorth.error.code);
    // 300,000,000 + 8,000,000 + 50,000 × 6,060.86
    expect(netWorth.value.total.amount.toString()).toBe("611043000");
    expect(netWorth.value.rates[0]).toMatchObject({
      origin: "manual",
      rate: "6060.8600000000",
      rateDate: "2026-11-16",
    });
  });

  it("rejects a local product name that doesn't match its type or the institution's country", async () => {
    const account = await createAccount(ana, { name: "Efectivo", kind: "cash" }, repositories);
    if (!account.ok) throw new Error(account.error.code);
    const wrongType = await addBalance(
      ana,
      addBalanceInputSchema.parse({
        accountId: account.value.accountId,
        instrumentType: "savings_account",
        aliasKey: "cda",
        name: "X",
        currency: "PYG",
        asOfDate: "2026-11-16",
        principalAmount: "1",
      }),
      repositories,
    );
    expect(wrongType).toEqual({ ok: false, error: { code: "product_not_available" } });
  });

  it("updates a balance with a new snapshot", async () => {
    const [position] = await repositories.balances.listPositionsWithLatestBalance(ana.tenantId);
    if (position === undefined) throw new Error("no position");
    expect(
      await recordBalance(
        ana,
        {
          positionId: position.positionId,
          asOfDate: "2026-11-30",
          principalAmount: "300000000",
          accruedInterestAmount: "9200000",
        },
        repositories.balances,
      ),
    ).toEqual({ ok: true, value: undefined });
    const [updated] = await repositories.balances.listPositionsWithLatestBalance(ana.tenantId);
    expect(updated?.latest).toMatchObject({
      asOfDate: "2026-11-30",
      accruedInterestAmount: "9200000.0000000000",
    });
  });
});

describe("household isolation (ADR-0008)", () => {
  it("never shows or changes another household's accounts, balances, institutions or rates", async () => {
    const own = await addInstitution(
      ana,
      { name: "Mi cooperativa", type: "cooperative", jurisdictionCode: "py" },
      repositories.institutions,
    );
    if (!own.ok) throw new Error(own.error.code);

    const brunoInstitutions = await listInstitutions(bruno, repositories.institutions);
    const visibleNames = brunoInstitutions.ok ? brunoInstitutions.value.map(({ name }) => name) : [];
    expect(visibleNames).toContain("Banco Nacional de Fomento");
    expect(visibleNames).not.toContain("Mi cooperativa");

    expect(await listAccounts(bruno, repositories.accounts)).toEqual({ ok: true, value: [] });
    expect(
      await createAccount(
        bruno,
        { name: "X", kind: "cooperative", institutionId: own.value.id },
        repositories,
      ),
    ).toEqual({
      ok: false,
      error: { code: "institution_not_found" },
    });

    const [anaAccount] = await repositories.accounts.listAccounts(ana.tenantId);
    const [anaPosition] = await repositories.balances.listPositionsWithLatestBalance(ana.tenantId);
    if (anaAccount === undefined || anaPosition === undefined) throw new Error("setup");
    expect(
      await addBalance(
        bruno,
        addBalanceInputSchema.parse({
          accountId: anaAccount.id,
          instrumentType: "savings_account",
          name: "X",
          currency: "PYG",
          asOfDate: "2026-11-16",
          principalAmount: "1",
        }),
        repositories,
      ),
    ).toEqual({ ok: false, error: { code: "account_not_found" } });
    expect(
      await recordBalance(
        bruno,
        { positionId: anaPosition.positionId, asOfDate: "2026-11-16", principalAmount: "0" },
        repositories.balances,
      ),
    ).toEqual({ ok: false, error: { code: "not_found" } });

    // Ana's manual USD rate is private: Bruno's USD balance still has no rate.
    const brunoAccount = await createAccount(
      bruno,
      { name: "BNF", kind: "bank", institutionId: bnfId },
      repositories,
    );
    if (!brunoAccount.ok) throw new Error("setup");
    await addBalance(
      bruno,
      addBalanceInputSchema.parse({
        accountId: brunoAccount.value.accountId,
        instrumentType: "savings_account",
        name: "USD",
        currency: "USD",
        asOfDate: "2026-11-16",
        principalAmount: "10",
      }),
      repositories,
    );
    expect((await netWorthOf(bruno)).ok).toBe(false);
  });
});

describe("joint accounts, debts and coverage details (ADR-0027)", () => {
  it("counts the household's part, subtracts debts, and keeps households apart", async () => {
    const carla = await createHousehold("Carla");
    const account = await createAccount(
      carla,
      { name: "Joint", kind: "bank", institutionId: bnfId },
      repositories,
    );
    if (!account.ok) throw new Error(account.error.code);
    const { accountId } = account.value;
    const add = async (instrumentType: string, principalAmount: string) => {
      const added = await addBalance(
        carla,
        addBalanceInputSchema.parse({
          accountId,
          instrumentType,
          name: instrumentType,
          currency: "PYG",
          asOfDate: "2026-11-16",
          principalAmount,
        }),
        repositories,
      );
      if (!added.ok) throw new Error(added.error.code);
      return added.value.positionId;
    };
    const total = async () => {
      const netWorth = await netWorthOf(carla);
      if (!netWorth.ok) throw new Error(netWorth.error.code);
      return netWorth.value.total.amount.toString();
    };
    const depositId = await add("time_deposit", "400000000");
    expect(await total()).toBe("400000000");

    // A sister outside the household: half the account is hers.
    const sister = { kind: "external" as const, accountId, name: "Sofía" };
    expect(await addAccountOwner(carla, sister, repositories.owners)).toEqual({ ok: true, value: undefined });
    expect(await total()).toBe("200000000");
    expect(await addAccountOwner(carla, sister, repositories.owners)).toEqual({
      ok: false,
      error: { code: "owner_already_added" },
    });

    // A spouse whose money is tracked together: two of the three parts.
    const spouse = { kind: "new_member" as const, accountId, name: "Diego" };
    expect((await addAccountOwner(carla, spouse, repositories.owners)).ok).toBe(true);
    const owners = await repositories.owners.listAccountOwners(carla.tenantId);
    expect(owners.map(({ name, householdMemberId }) => [name, householdMemberId !== null])).toEqual([
      ["Carla", true],
      ["Sofía", false],
      ["Diego", true],
    ]);
    const [self, external, member] = owners;
    if (self === undefined || external === undefined || member === undefined) throw new Error("owners");
    const remove = (accountOwnerId: string) =>
      removeAccountOwner(carla, { accountId, accountOwnerId }, repositories.owners);
    expect((await remove(member.accountOwnerId)).ok).toBe(true);
    expect(await remove(self.accountOwnerId)).toEqual({
      ok: false,
      error: { code: "last_household_owner" },
    });

    // The loan is shared too: half of 50M.
    const loanId = await add("liability", "50000000");
    expect(await total()).toBe("175000000");
    expect((await remove(external.accountOwnerId)).ok).toBe(true);
    expect(await total()).toBe("350000000");

    // Coverage details.
    const purpose = { positionId: depositId, depositPurpose: "foreign_trade_guarantee" as const };
    expect((await setDepositPurpose(carla, purpose, repositories.coverageDetails)).ok).toBe(true);
    const [stored] = await repositories.balances.listPositionsWithLatestBalance(carla.tenantId);
    expect(stored?.depositPurpose).toBe("foreign_trade_guarantee");
    expect(
      await setDepositPurpose(carla, { ...purpose, positionId: loanId }, repositories.coverageDetails),
    ).toEqual({ ok: false, error: { code: "invalid_request" } });
    if (self.householdMemberId === null) throw new Error("member");
    const exclusion = {
      householdMemberId: self.householdMemberId,
      institutionId: bnfId,
      exclusions: ["managers_and_directors" as const],
    };
    expect((await setDepositorExclusions(carla, exclusion, repositories)).ok).toBe(true);
    expect(await repositories.coverageDetails.listExclusions(carla.tenantId)).toEqual([
      {
        householdMemberId: self.householdMemberId,
        institutionId: bnfId,
        exclusion: "managers_and_directors",
      },
    ]);

    // Another household can't read or change any of it.
    expect(await repositories.owners.listAccountOwners(bruno.tenantId)).not.toContainEqual(
      expect.objectContaining({ accountId }),
    );
    expect(await repositories.coverageDetails.listExclusions(bruno.tenantId)).toEqual([]);
    expect(await addAccountOwner(bruno, sister, repositories.owners)).toEqual({
      ok: false,
      error: { code: "account_not_found" },
    });
    expect(
      await removeAccountOwner(
        bruno,
        { accountId, accountOwnerId: self.accountOwnerId },
        repositories.owners,
      ),
    ).toEqual({ ok: false, error: { code: "not_found" } });
    expect(await setDepositPurpose(bruno, purpose, repositories.coverageDetails)).toEqual({
      ok: false,
      error: { code: "position_not_found" },
    });
    expect(await setDepositorExclusions(bruno, exclusion, repositories)).toEqual({
      ok: false,
      error: { code: "not_found" },
    });
    // Nor add Carla as an owner of their own account.
    const [brunoAccount] = await repositories.accounts.listAccounts(bruno.tenantId);
    if (brunoAccount === undefined) throw new Error("setup");
    expect(
      await addAccountOwner(
        bruno,
        { kind: "member", accountId: brunoAccount.id, householdMemberId: self.householdMemberId },
        repositories.owners,
      ),
    ).toEqual({ ok: false, error: { code: "not_found" } });

    // Clearing the declaration removes it.
    await setDepositorExclusions(carla, { ...exclusion, exclusions: [] }, repositories);
    expect(await repositories.coverageDetails.listExclusions(carla.tenantId)).toEqual([]);
  });
});
