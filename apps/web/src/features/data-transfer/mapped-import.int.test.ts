// SPDX-License-Identifier: AGPL-3.0-only
import { parseEntityId, parseIsoDate } from "@tego/core";
import {
  createDatabaseConnection,
  findBusinessDayCalendar,
  importTemplates,
  tenants,
  users,
  type DatabaseConnection,
  type ImportKind,
} from "@tego/db";
import { runMigrations, seedReferenceData } from "@tego/db/tooling";
import { loadJurisdictionRegistry } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createTranslator } from "next-intl";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import messages from "../../../messages/en.json";
import { type TenantContext } from "../../server/tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createAccount } from "../accounts/account-service";
import { createBalanceRepository } from "../balances/balance-repository";
import { createCashflowRepository } from "../fixed-income/cashflow-repository";
import { createDepositRepository } from "../fixed-income/deposit-repository";
import { createInstitutionRepository } from "../institutions/institution-repository";
import { createInvestmentRepository } from "../investments/investment-repository";
import { getInvestment, undoInvestmentEntry } from "../investments/investment-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createDataTransferRepository } from "./data-transfer-repository";
import { type ImportMapping } from "./import-mapping";
import { createImportTemplateRepository } from "./import-template-repository";
import { importMappedFile } from "./mapped-import-service";

// Both only work inside a request of the framework.
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: () => Promise.resolve(createTranslator({ locale: "en", messages })),
}));

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

const today = parseIsoDate("2026-12-26");
if (!today.ok) throw new Error("date");
const asOf = today.value;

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

const dependencies = () => ({
  accounts: createAccountRepository(connection.db),
  data: createDataTransferRepository(connection.db),
  deposits: createDepositRepository(connection.db),
  institutions: createInstitutionRepository(connection.db),
  cashflows: createCashflowRepository(connection.db),
  investments: createInvestmentRepository(connection.db),
  balances: createBalanceRepository(connection.db),
  resolutions: createResolutionRepository(connection.db),
  loadCalendar: (reference: Parameters<typeof findBusinessDayCalendar>[1]) =>
    findBusinessDayCalendar(connection.db, reference),
  asOf,
});

/** A household with one account. */
async function createHousehold(name: string): Promise<{ context: TenantContext; accountId: string }> {
  const userId = uuidv7();
  const tenantId = parseEntityId("tenant", uuidv7());
  if (!tenantId.ok) throw new Error("id");
  await connection.db.insert(users).values({ id: userId, name, email: `${userId}@example.org` });
  await connection.db
    .insert(tenants)
    .values({ id: tenantId.value, name, slug: userId, createdAt: new Date() });
  const context: TenantContext = { userId, userName: name, tenantId: tenantId.value, role: "owner" };
  const account = await createAccount(context, { name: "Broker", kind: "brokerage" }, dependencies());
  if (!account.ok) throw new Error(account.error.code);
  return { context, accountId: account.value.accountId };
}

async function importFile(
  context: TenantContext,
  kind: ImportKind,
  mapping: ImportMapping,
  text: string,
  commit = false,
) {
  const imported = await importMappedFile(
    context,
    { text, kind, mapping, locale: "en", commit },
    dependencies(),
  );
  if (!imported.ok) throw new Error(imported.error.code);
  if (imported.value.kind !== "rows") throw new Error(imported.value.kind);
  return imported.value;
}
const statusesOf = ({ rows }: Awaited<ReturnType<typeof importFile>>) =>
  rows.map(({ line, status }) => [line, status]);

const heldMapping = (accountId: string): ImportMapping => ({
  columns: { symbol: "Ticker", name: "Name", quantity: "Units", unit_cost: "Average", price: "Price" },
  fixed: { account: accountId, product: "stock", currency: "USD", date: "2026-01-02" },
  choices: {},
  decimalSeparator: ".",
});
const HELD = "Ticker,Name,Units,Average,Price\nEXMP,Example shares,10,100.00,130\nOTHR,Other shares,3,20,\n";

const entryMapping = (accountId: string): ImportMapping => ({
  columns: {
    date: "Fecha",
    type: "Operación",
    symbol: "Especie",
    quantity: "Cantidad",
    amount: "Importe",
    fee: "Comisión",
  },
  fixed: { account: accountId },
  choices: { type: { compra: "buy", venta: "sell", dividendo: "dividend", transferencia: "ignore" } },
  dateOrder: "day_first",
  decimalSeparator: ",",
});
const entries = (...rows: string[]) =>
  `Mi bróker\nFecha;Operación;Especie;Cantidad;Importe;Comisión\n${rows.join("\n")}\n`;

async function findPosition(context: TenantContext, symbol: string) {
  const held = await dependencies().investments.listInvestments(context.tenantId);
  const positionId = held.find((investment) => investment.symbol === symbol)?.positionId ?? "";
  const investment = await getInvestment(context, positionId, dependencies());
  if (!investment.ok) throw new Error(investment.error.code);
  return investment.value;
}

describe("importing any CSV (ADR-0039)", () => {
  it("adds what's held, once", async () => {
    const { context, accountId } = await createHousehold("Ana");
    const preview = await importFile(context, "investments", heldMapping(accountId), HELD);
    expect(statusesOf(preview)).toEqual([
      [2, "ready"],
      [3, "ready"],
    ]);
    expect(preview.rows[0]?.details).toBe("10 units · Cost: $1,000.00 · Since Jan 2, 2026");
    // Looking doesn't write.
    expect(await dependencies().investments.listInvestments(context.tenantId)).toEqual([]);

    const imported = await importFile(context, "investments", heldMapping(accountId), HELD, true);
    expect(imported.importedCount).toBe(2);
    const { returns, latestPrice } = await findPosition(context, "EXMP");
    expect(latestPrice?.price.amount.toFixed()).toBe("130");
    expect(returns.holding.cost?.amount.toFixed()).toBe("1000");

    const again = await importFile(context, "investments", heldMapping(accountId), HELD, true);
    expect(statusesOf(again)).toEqual([
      [2, "duplicate"],
      [3, "duplicate"],
    ]);
  });

  it("asks to put together units that come in several rows, and refuses what a form would", async () => {
    const { context, accountId } = await createHousehold("Ana");
    const text = `${HELD}EXMP,Example shares,5,90,\nNEG,Short,-5,1,\nZERO,Nothing,0,1,\n`;
    const { rows } = await importFile(context, "investments", heldMapping(accountId), text);
    expect(rows.slice(2).map(({ status, errors }) => [status, errors])).toEqual([
      ["error", [messages.dataTransfer.rowErrors.repeated_in_file]],
      ["error", ["Units is negative, which we didn't expect here"]],
      ["error", [messages.dataTransfer.rowErrors.invalid_row]],
    ]);
    const future = {
      ...heldMapping(accountId),
      fixed: { ...heldMapping(accountId).fixed, date: "2027-01-01" },
    };
    expect((await importFile(context, "investments", future, HELD)).rows[0]?.errors).toEqual([
      messages.errors.date_in_future,
    ]);
  });

  it("records entries from the oldest, whatever the file's order", async () => {
    const { context, accountId } = await createHousehold("Ana");
    await importFile(context, "investments", heldMapping(accountId), HELD, true);
    // Newest first, as brokers often write them. The sale needs the units bought before.
    const text = entries(
      "05/03/2026;Venta;EXMP;-15;1.800,00;5,00",
      "04/03/2026;Transferencia;;;999,00;",
      "03/03/2026;Dividendo;EXMP;;12,50;",
      "02/03/2026;Compra;exmp;10;-1.200,00;5,00",
    );
    const preview = await importFile(context, "investment_entries", entryMapping(accountId), text);
    expect(statusesOf(preview)).toEqual([
      [3, "ready"],
      [5, "ready"],
      [6, "ready"],
    ]);
    expect(preview.ignoredCount).toBe(1);
    expect(preview.rows[2]?.details).toBe("Purchase · Mar 2, 2026 · 10 units · $1,200.00 · Fee: $5.00");
    expect((await findPosition(context, "EXMP")).history.entries).toEqual([]);

    const imported = await importFile(context, "investment_entries", entryMapping(accountId), text, true);
    expect(imported.importedCount).toBe(3);
    const { history, returns } = await findPosition(context, "EXMP");
    expect(history.entries.map(({ type, date }) => [type, date])).toEqual([
      ["buy", "2026-03-02"],
      ["dividend", "2026-03-03"],
      ["sell", "2026-03-05"],
    ]);
    // 10 + 10 − 15 units; average cost (1,000 + 1,205) ÷ 20.
    expect(returns.holding.quantity.toFixed()).toBe("5");
    expect(returns.holding.cost?.amount.toFixed(2)).toBe("551.25");

    const again = await importFile(context, "investment_entries", entryMapping(accountId), text, true);
    expect(again.importedCount).toBe(0);
    expect(again.rows.map(({ status }) => status)).toEqual(["duplicate", "duplicate", "duplicate"]);
  });

  it("counts equal rows: only those not recorded yet are added", async () => {
    const { context, accountId } = await createHousehold("Ana");
    await importFile(context, "investments", heldMapping(accountId), HELD, true);
    const buy = "02/03/2026;Compra;EXMP;1;120,00;";
    const mapping = entryMapping(accountId);
    expect((await importFile(context, "investment_entries", mapping, entries(buy), true)).importedCount).toBe(
      1,
    );
    const both = await importFile(context, "investment_entries", mapping, entries(buy, buy), true);
    expect(statusesOf(both)).toEqual([
      [3, "duplicate"],
      [4, "imported"],
    ]);
    // One undone isn't recorded any more.
    const { positionId, history } = await findPosition(context, "EXMP");
    const undone = await undoInvestmentEntry(
      context,
      { positionId, activityId: history.entries[0]?.activityId ?? "" },
      dependencies(),
    );
    expect(undone.ok).toBe(true);
    const third = await importFile(context, "investment_entries", mapping, entries(buy, buy), true);
    expect(third.importedCount).toBe(1);
  });

  it("says why an entry can't be recorded, and records nothing for it", async () => {
    const { context, accountId } = await createHousehold("Ana");
    await importFile(context, "investments", heldMapping(accountId), HELD, true);
    const text = entries(
      "02/03/2026;Venta;EXMP;11;1.000,00;",
      "02/03/2026;Compra;NOPE;1;1,00;",
      "01/01/2026;Compra;EXMP;1;100,00;",
      "02/03/2026;Dividendo;EXMP;;-12,00;",
      "31/02/2026;Compra;EXMP;1;1.5;",
      "02/03/2026;Canje;EXMP;1;1,00;",
      "02/03/2026;Compra;EXMP;;1,00;",
    );
    const { rows } = await importFile(context, "investment_entries", entryMapping(accountId), text, true);
    const { rowErrors } = messages.dataTransfer;
    expect(rows.map(({ errors }) => errors)).toEqual([
      [messages.errors.units_not_held],
      [rowErrors.unknown_investment],
      [messages.errors.entry_before_start],
      ["Amount is negative, which we didn't expect here"],
      ["Date isn't a valid date (use YYYY-MM-DD or DD/MM/YYYY)", "Amount isn't a valid number"],
      ["Invalid value in Activity"],
      ["Units is missing"],
    ]);
    expect((await findPosition(context, "EXMP")).history.entries).toEqual([]);
  });

  it("refuses another currency, and works out the total from the price of one", async () => {
    const { context, accountId } = await createHousehold("Ana");
    await importFile(context, "investments", heldMapping(accountId), HELD, true);
    const mapping: ImportMapping = {
      columns: { date: "d", type: "t", symbol: "s", quantity: "q", unit_price: "p", currency: "c" },
      fixed: { account: accountId },
      choices: { type: { b: "buy" }, currency: { usd: "USD", pyg: "PYG" } },
      dateOrder: "day_first",
      decimalSeparator: ".",
    };
    const text = "d,t,s,q,p,c\n2026-03-02,B,EXMP,3,100.5,USD\n2026-03-02,B,EXMP,3,100.5,PYG\n";
    const { rows } = await importFile(context, "investment_entries", mapping, text);
    expect(rows[0]?.details).toContain("$301.50");
    expect(rows[1]?.errors).toEqual(["The currency isn't the investment's (USD)"]);
  });

  it("adds deposits with the product's usual terms, once", async () => {
    const { context, accountId } = await createHousehold("Ana");
    const mapping: ImportMapping = {
      columns: {
        account: "Cuenta",
        name: "Número",
        principal: "Capital",
        annual_rate_percent: "TNA",
        start_date: "Inicio",
        maturity_date: "Vence",
      },
      fixed: { product: "time_deposit", currency: "PYG" },
      choices: { account: { "001-23": accountId } },
      dateOrder: "day_first",
      decimalSeparator: ",",
    };
    const text =
      "Cuenta;Número;Capital;TNA;Inicio;Vence\n" +
      "001-23;Nro. 1;Gs. 100.000.000;9,5 %;15/01/2026;15/01/2027\n" +
      "001-99;Nro. 2;-5;9,5 %;15/01/2026;15/01/2027\n";
    const preview = await importFile(context, "deposits", mapping, text);
    expect(preview.rows[0]).toMatchObject({
      status: "ready",
      accountName: "Broker",
      details: "₲100,000,000 · 9.5% · Jan 15, 2026 – Jan 15, 2027",
    });
    expect(preview.rows[1]).toMatchObject({
      status: "error",
      errors: ["There's no account with that name", "Principal isn't a valid number"],
    });
    expect((await importFile(context, "deposits", mapping, text, true)).importedCount).toBe(1);
    expect(statusesOf(await importFile(context, "deposits", mapping, text, true))).toEqual([
      [2, "duplicate"],
      [3, "error"],
    ]);
  });

  it("never touches another household's account", async () => {
    const ana = await createHousehold("Ana");
    const bruno = await createHousehold("Bruno");
    await importFile(ana.context, "investments", heldMapping(ana.accountId), HELD, true);
    const held = await importFile(bruno.context, "investments", heldMapping(ana.accountId), HELD, true);
    expect(held.rows[0]?.errors).toEqual([messages.errors.account_not_found]);
    const buy = entries("02/03/2026;Compra;EXMP;1;120,00;");
    const recorded = await importFile(
      bruno.context,
      "investment_entries",
      entryMapping(ana.accountId),
      buy,
      true,
    );
    expect(recorded.rows[0]?.errors).toEqual([messages.dataTransfer.rowErrors.unknown_account]);
    expect((await findPosition(ana.context, "EXMP")).history.entries).toEqual([]);
  });

  it("says which columns are missing", async () => {
    const { context, accountId } = await createHousehold("Ana");
    const imported = await importMappedFile(
      context,
      {
        text: "Ticker,Name\nA,B\n",
        kind: "investments",
        mapping: heldMapping(accountId),
        locale: "en",
        commit: true,
      },
      dependencies(),
    );
    expect(imported.ok && imported.value).toEqual({
      kind: "missing_columns",
      columns: ["Units", "Average", "Price"],
    });
  });
});

describe("import templates", () => {
  const templates = () => createImportTemplateRepository(connection.db);

  it("are saved, replaced by name and deleted, each household its own", async () => {
    const ana = await createHousehold("Ana");
    const bruno = await createHousehold("Bruno");
    const mapping = heldMapping(ana.accountId);
    const { tenantId } = ana.context;
    await templates().saveTemplate(tenantId, { name: "My broker", kind: "investment_entries", mapping });
    await templates().saveTemplate(tenantId, { name: "My broker", kind: "investments", mapping });
    const [saved, ...others] = await templates().listTemplates(tenantId);
    expect(others).toEqual([]);
    expect(saved).toMatchObject({ name: "My broker", kind: "investments", mapping });

    expect(await templates().listTemplates(bruno.context.tenantId)).toEqual([]);
    expect(await templates().deleteTemplate(bruno.context.tenantId, saved?.id ?? "")).toBe(false);
    expect(await templates().deleteTemplate(tenantId, saved?.id ?? "")).toBe(true);
    expect(await templates().listTemplates(tenantId)).toEqual([]);
  });

  it("leaves out one it can't read", async () => {
    const { context } = await createHousehold("Ana");
    await connection.db.insert(importTemplates).values({
      tenantId: context.tenantId,
      name: "Old",
      kind: "deposits",
      mapping: { columns: { unknown_field: "x" } },
    });
    expect(await templates().listTemplates(context.tenantId)).toEqual([]);
  });
});
