// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, parseCurrencyCode, parseEntityId, parseIsoDate } from "@tego/core";
import { createDatabaseConnection, tenants, users, type DatabaseConnection } from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createOwnerRepository } from "../accounts/owner-repository";
import { addAccountOwner } from "../accounts/owner-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { addBalanceInputSchema } from "../balances/balance-schemas";
import { addBalance } from "../balances/balance-service";
import { moveMoney } from "../balances/money-movement";
import { createFxRateRepository } from "../fx/fx-rate-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { getHouseholdCoverage } from "../insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../insurance-coverage/create-coverage-dependencies";
import { getNetWorthHistory } from "../net-worth/net-worth-history-service";
import { getNetWorth } from "../net-worth/net-worth-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createPhysicalAssetRepository } from "./physical-asset-repository";
import {
  addPhysicalAssetInputSchema,
  sellPhysicalAssetInputSchema,
  type AddPhysicalAssetInput,
} from "./physical-asset-schemas";
import {
  addPhysicalAsset,
  deletePhysicalAsset,
  getPhysicalAsset,
  listPhysicalAssets,
  recordAssetValue,
  renamePhysicalAsset,
  sellPhysicalAsset,
  undoAssetSale,
} from "./physical-asset-service";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

const repositories = () => ({
  accounts: createAccountRepository(connection.db),
  assets: createPhysicalAssetRepository(connection.db),
  balances: createBalanceRepository(connection.db),
  institutions: createInstitutionRepository(connection.db),
  owners: createOwnerRepository(connection.db),
});

async function createHousehold(name: string): Promise<TenantContext> {
  const userId = uuidv7();
  const tenantId = parseEntityId("tenant", uuidv7());
  if (!tenantId.ok) throw new Error("id");
  await connection.db.insert(users).values({ id: userId, name, email: `${userId}@example.org` });
  await connection.db
    .insert(tenants)
    .values({ id: tenantId.value, name, slug: userId, createdAt: new Date() });
  return { userId, userName: name, tenantId: tenantId.value, role: "owner" };
}

const house = (changes: Partial<Record<keyof AddPhysicalAssetInput, string>> = {}) =>
  addPhysicalAssetInputSchema.parse({
    instrumentType: "real_estate",
    name: "House",
    currency: "PYG",
    value: "900000000",
    asOfDate: "2026-06-01",
    ...changes,
  });

async function add(context: TenantContext, input = house()): Promise<string> {
  const added = await addPhysicalAsset(context, input, repositories());
  if (!added.ok) throw new Error(added.error.code);
  return added.value.assetId;
}

async function evaluate(context: TenantContext) {
  const asOf = parseIsoDate("2026-12-26");
  const pyg = parseCurrencyCode("PYG");
  if (!asOf.ok || !pyg.ok) throw new Error("input");
  const coverage = await getHouseholdCoverage(context, createCoverageDependencies(connection.db, asOf.value));
  if (!coverage.ok) throw new Error(coverage.error.code);
  const netWorth = await getNetWorth(context, coverage.value, {
    baseCurrency: pyg.value,
    fxRates: createFxRateRepository(connection.db),
  });
  if (!netWorth.ok) throw new Error(netWorth.error.code);
  return { coverage: coverage.value, total: netWorth.value.total.amount.toString() };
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
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

describe("physical assets", () => {
  it("count in net worth with their latest value, but never as money outside institutions", async () => {
    const ana = await createHousehold("Ana");
    const assetId = await add(ana);
    const updated = await recordAssetValue(
      ana,
      { assetId, value: "950000000", asOfDate: "2026-12-01" },
      repositories(),
    );
    expect(updated.ok).toBe(true);

    const { coverage, total } = await evaluate(ana);
    expect(total).toBe("950000000");
    expect(coverage.outsideInstitutions).toEqual([]);
    expect(coverage.undetermined).toEqual([]);

    const asset = await getPhysicalAsset(ana, assetId, repositories().assets);
    expect(asset.ok && asset.value.values).toEqual([
      { asOfDate: "2026-12-01", value: "950000000.0000000000" },
      { asOfDate: "2026-06-01", value: "900000000.0000000000" },
    ]);
  });

  it("counts only the household's part of one shared with someone else", async () => {
    const ana = await createHousehold("Ana");
    const assetId = await add(ana);
    const shared = await addAccountOwner(
      ana,
      { accountId: assetId, kind: "external", name: "Sofía" },
      repositories().owners,
    );
    expect(shared.ok).toBe(true);
    expect((await evaluate(ana)).total).toBe("450000000");
  });

  it("aren't accounts: nothing else can be kept in one", async () => {
    const ana = await createHousehold("Ana");
    const assetId = await add(ana);
    expect(await repositories().accounts.listAccounts(ana.tenantId)).toEqual([]);
    const balance = await addBalance(
      ana,
      addBalanceInputSchema.parse({
        accountId: assetId,
        instrumentType: "cash",
        name: "Cash",
        currency: "PYG",
        principalAmount: "1",
        asOfDate: "2026-12-01",
      }),
      repositories(),
    );
    expect(!balance.ok && balance.error.code).toBe("account_not_found");
  });

  it("can't be added to an account", async () => {
    const ana = await createHousehold("Ana");
    const account = await createAccount(ana, { name: "Cash", kind: "cash" }, repositories());
    if (!account.ok) throw new Error(account.error.code);
    const added = await addBalance(
      ana,
      addBalanceInputSchema.parse({
        accountId: account.value.accountId,
        instrumentType: "real_estate",
        name: "House",
        currency: "PYG",
        principalAmount: "1",
        asOfDate: "2026-12-01",
      }),
      repositories(),
    );
    expect(!added.ok && added.error.code).toBe("invalid_request");
  });

  it("can be renamed and deleted, and then stop counting", async () => {
    const ana = await createHousehold("Ana");
    const assetId = await add(ana);
    expect((await renamePhysicalAsset(ana, { assetId, name: "Flat" }, repositories().assets)).ok).toBe(true);
    const listed = await listPhysicalAssets(ana, repositories().assets);
    expect(listed.ok && listed.value.map(({ name }) => name)).toEqual(["Flat"]);

    expect((await deletePhysicalAsset(ana, { assetId }, repositories().assets)).ok).toBe(true);
    expect(await listPhysicalAssets(ana, repositories().assets)).toEqual({ ok: true, value: [] });
    expect((await evaluate(ana)).total).toBe("0");
    // Its hidden account doesn't come back as an ordinary one.
    expect(await repositories().accounts.listAccounts(ana.tenantId)).toEqual([]);
    const again = await deletePhysicalAsset(ana, { assetId }, repositories().assets);
    expect(!again.ok && again.error.code).toBe("not_found");
  });

  it("belong to one household", async () => {
    const ana = await createHousehold("Ana");
    const bruno = await createHousehold("Bruno");
    const assetId = await add(ana);
    const { assets } = repositories();
    const outcomes = [
      await getPhysicalAsset(bruno, assetId, assets),
      await recordAssetValue(bruno, { assetId, value: "1", asOfDate: "2026-12-01" }, repositories()),
      await renamePhysicalAsset(bruno, { assetId, name: "Mine" }, assets),
      await deletePhysicalAsset(bruno, { assetId }, assets),
    ];
    expect(outcomes.map((outcome) => !outcome.ok && outcome.error.code)).toEqual(
      Array.from({ length: 4 }, () => "not_found"),
    );
    expect(await listPhysicalAssets(bruno, assets)).toEqual({ ok: true, value: [] });
    expect((await evaluate(ana)).total).toBe("900000000");
  });

  it("an ordinary account can't be changed as if it were one", async () => {
    const ana = await createHousehold("Ana");
    const account = await createAccount(ana, { name: "Cash", kind: "cash" }, repositories());
    if (!account.ok) throw new Error(account.error.code);
    const assetId = account.value.accountId;
    const deleted = await deletePhysicalAsset(ana, { assetId }, repositories().assets);
    expect(!deleted.ok && deleted.error.code).toBe("not_found");
    expect(await repositories().accounts.listAccounts(ana.tenantId)).toHaveLength(1);
  });

  describe("selling one", () => {
    const today = parseIsoDate("2026-12-26");
    if (!today.ok) throw new Error("today");
    const asOf = today.value;
    const dependencies = () => ({
      ...repositories(),
      resolutions: createResolutionRepository(connection.db),
      asOf,
    });
    const sell = (context: TenantContext, input: Record<string, string>) =>
      sellPhysicalAsset(context, sellPhysicalAssetInputSchema.parse(input), dependencies());
    const codeOf = (result: { ok: true } | { ok: false; error: { code: string } }) =>
      result.ok ? "ok" : result.error.code;

    async function addSavings(context: TenantContext): Promise<string> {
      const account = await createAccount(context, { name: "Home", kind: "other" }, repositories());
      if (!account.ok) throw new Error(account.error.code);
      const added = await addBalance(
        context,
        addBalanceInputSchema.parse({
          accountId: account.value.accountId,
          instrumentType: "cash",
          name: "Cash",
          currency: "PYG",
          asOfDate: "2026-06-01",
          principalAmount: "1000",
        }),
        repositories(),
      );
      if (!added.ok) throw new Error(added.error.code);
      return added.value.positionId;
    }

    it("stops counting from that day, keeps the past, and moves the money", async () => {
      const ana = await createHousehold("Ana");
      const assetId = await add(ana);
      const cash = await addSavings(ana);
      const sale = { assetId, soldOn: "2026-10-10", amount: "950000000", moneyPositionId: cash };
      expect(codeOf(await sell(ana, sale))).toBe("ok");
      expect(codeOf(await sell(ana, sale))).toBe("asset_already_sold");
      expect((await evaluate(ana)).total).toBe("950001000");
      const pyg = parseCurrencyCode("PYG");
      if (!pyg.ok) throw new Error("PYG");
      const points = await getNetWorthHistory(ana, {
        ...createCoverageDependencies(connection.db, asOf),
        baseCurrency: pyg.value,
        months: 3,
      });
      expect(points.map(({ date, total }) => [date, total?.amount.toString()])).toEqual([
        ["2026-09-30", "900001000"],
        ["2026-10-31", "950001000"],
        ["2026-11-30", "950001000"],
        ["2026-12-26", "950001000"],
      ]);
      const found = await getPhysicalAsset(ana, assetId, repositories().assets);
      expect(found.ok && found.value).toMatchObject({ soldOn: "2026-10-10", sale: { moneyProduct: "Cash" } });

      expect(codeOf(await undoAssetSale(ana, { assetId }, dependencies()))).toBe("ok");
      expect((await evaluate(ana)).total).toBe("900001000");
      expect(codeOf(await undoAssetSale(ana, { assetId }, dependencies()))).toBe("not_found");
      // It can be sold again, this time without saying where the money went.
      expect(codeOf(await sell(ana, { assetId, soldOn: "2026-11-10", amount: "1" }))).toBe("ok");
      expect((await evaluate(ana)).total).toBe("1000");
    });

    it("isn't undone once the money was spent", async () => {
      const ana = await createHousehold("Ana");
      const assetId = await add(ana);
      const cash = await addSavings(ana);
      await sell(ana, { assetId, soldOn: "2026-10-10", amount: "500", moneyPositionId: cash });
      const spent = parseIsoDate("2026-10-10");
      if (!spent.ok) throw new Error("date");
      const found = (await repositories().balances.listPositionsWithLatestBalance(ana.tenantId)).find(
        ({ positionId }) => positionId === cash,
      );
      const pyg = parseCurrencyCode("PYG");
      if (found === undefined || !pyg.ok) throw new Error("cash");
      const isMoved = await connection.db.transaction((transaction) =>
        moveMoney(
          transaction,
          ana.tenantId,
          {
            key: "spent",
            type: "withdrawal",
            product: { positionId: cash, accountId: found.accountId },
            date: spent.value,
            amount: createMoney("1200", pyg.value),
          },
          { createdBy: ana.userId },
        ),
      );
      expect(isMoved).toBe(true);
      expect(codeOf(await undoAssetSale(ana, { assetId }, dependencies()))).toBe("money_already_spent");
      expect((await evaluate(ana)).total).toBe("300");
    });

    it("refuses impossible dates, other currencies and other households", async () => {
      const ana = await createHousehold("Ana");
      const bruno = await createHousehold("Bruno");
      const assetId = await add(ana);
      const dollars = await add(ana, house({ currency: "USD" }));
      const cash = await addSavings(ana);
      expect(codeOf(await sell(ana, { assetId, soldOn: "2026-12-27", amount: "1" }))).toBe("date_in_future");
      expect(codeOf(await sell(ana, { assetId, soldOn: "2026-05-31", amount: "1" }))).toBe(
        "entry_before_start",
      );
      const other = { assetId: dollars, soldOn: "2026-10-10", amount: "1", moneyPositionId: cash };
      expect(codeOf(await sell(ana, other))).toBe("position_not_found");
      expect(codeOf(await sell(bruno, { assetId, soldOn: "2026-10-10", amount: "1" }))).toBe("not_found");
      await sell(ana, { assetId, soldOn: "2026-10-10", amount: "1" });
      expect(codeOf(await undoAssetSale(bruno, { assetId }, dependencies()))).toBe("not_found");
    });
  });
});
