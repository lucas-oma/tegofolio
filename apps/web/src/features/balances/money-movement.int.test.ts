// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, parseCurrencyCode, parseEntityId, parseIsoDate, type TenantId } from "@tego/core";
import {
  accounts,
  createDatabaseConnection,
  holdingsSnapshots,
  instruments,
  positions,
  tenants,
  users,
  type DatabaseConnection,
} from "@tego/db";
import { runMigrations } from "@tego/db/tooling";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { asc, eq } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { moveMoney, undoMoneyMovement, type MoneyMovement, type MoneyProduct } from "./money-movement";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;

const toDate = (value: string) => {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
};
const usd = parseCurrencyCode("USD");
if (!usd.ok) throw new Error("USD");
const currency = usd.value;

type Savings = { readonly tenantId: TenantId; readonly userId: string; readonly product: MoneyProduct };

/** A savings account with 100 on 1 June. */
async function createSavings(): Promise<Savings> {
  const { db } = connection;
  const userId = uuidv7();
  const tenant = parseEntityId("tenant", uuidv7());
  if (!tenant.ok) throw new Error("id");
  const tenantId = tenant.value;
  await db.insert(users).values({ id: userId, name: "Ana", email: `${userId}@example.org` });
  await db.insert(tenants).values({ id: tenantId, name: "Ana", slug: userId, createdAt: new Date() });
  const [account] = await db
    .insert(accounts)
    .values({ tenantId, name: "Bank", kind: "bank", trackingMode: "holdings" })
    .returning({ id: accounts.id });
  const [instrument] = await db
    .insert(instruments)
    .values({
      tenantId,
      instrumentType: "savings_account",
      name: "Savings",
      currency,
      valuationMode: "manual_price",
    })
    .returning({ id: instruments.id });
  if (account === undefined || instrument === undefined) throw new Error("setup");
  const [position] = await db
    .insert(positions)
    .values({ tenantId, accountId: account.id, instrumentId: instrument.id, openedOn: "2026-06-01" })
    .returning({ id: positions.id });
  if (position === undefined) throw new Error("setup");
  const savings = { tenantId, userId, product: { positionId: position.id, accountId: account.id } };
  await type(savings, "2026-06-01", "100");
  return savings;
}

/** A balance the household typed. */
async function type({ tenantId, product }: Savings, asOfDate: string, principalAmount: string) {
  await connection.db
    .insert(holdingsSnapshots)
    .values({ tenantId, positionId: product.positionId, asOfDate, principalAmount, currency });
}

const move = (
  { tenantId, userId, product }: Savings,
  kind: MoneyMovement["type"],
  key: string,
  date: string,
  amount: string,
) =>
  connection.db.transaction((transaction) =>
    moveMoney(
      transaction,
      tenantId,
      { key, type: kind, product, date: toDate(date), amount: createMoney(amount, currency) },
      { createdBy: userId },
    ),
  );

const undo = ({ tenantId, userId }: Savings, key: string, whenSpent: "refuse" | "leave_zero" = "refuse") =>
  connection.db.transaction((transaction) =>
    undoMoneyMovement(transaction, tenantId, key, {
      reversedOn: toDate("2026-12-26"),
      createdBy: userId,
      whenSpent,
    }),
  );

async function balances({ product }: Savings) {
  const rows = await connection.db
    .select()
    .from(holdingsSnapshots)
    .where(eq(holdingsSnapshots.positionId, product.positionId))
    .orderBy(asc(holdingsSnapshots.asOfDate));
  return rows.map(({ asOfDate, principalAmount }) => [asOfDate.slice(5), Number(principalAmount)]);
}

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 4,
  });
  await runMigrations(connection.db);
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

describe("money movements", () => {
  it("recorded out of order all count", async () => {
    const savings = await createSavings();
    await move(savings, "deposit", "a", "2026-06-10", "50");
    await move(savings, "withdrawal", "b", "2026-06-05", "30");
    expect(await balances(savings)).toEqual([
      ["06-01", 100],
      ["06-05", 70],
      ["06-10", 120],
    ]);
  });

  it("don't change a balance typed for a later day", async () => {
    const savings = await createSavings();
    await type(savings, "2026-06-20", "500");
    expect(await move(savings, "deposit", "a", "2026-06-10", "50")).toBe(true);
    expect((await balances(savings)).at(-1)).toEqual(["06-20", 500]);
    expect(await undo(savings, "a")).toBe(true);
    expect((await balances(savings)).at(-1)).toEqual(["06-20", 500]);
  });

  it("can be undone in any order", async () => {
    const savings = await createSavings();
    await move(savings, "deposit", "a", "2026-06-05", "50");
    await move(savings, "deposit", "b", "2026-06-10", "7");
    await undo(savings, "b");
    await undo(savings, "a");
    expect(await balances(savings)).toEqual([
      ["06-01", 100],
      ["06-05", 100],
      ["06-10", 100],
    ]);
  });

  it("can't take more than there is, on that day or later", async () => {
    const savings = await createSavings();
    expect(await move(savings, "withdrawal", "a", "2026-06-10", "101")).toBe(false);
    expect(await move(savings, "withdrawal", "b", "2026-06-10", "80")).toBe(true);
    expect(await move(savings, "withdrawal", "c", "2026-06-05", "30")).toBe(false);
    expect(await balances(savings)).toEqual([
      ["06-01", 100],
      ["06-10", 20],
    ]);
  });

  it("that brought money already spent aren't undone, unless asked to leave zero", async () => {
    const savings = await createSavings();
    await move(savings, "deposit", "a", "2026-06-05", "50");
    await move(savings, "withdrawal", "b", "2026-06-10", "120");
    expect(await undo(savings, "a")).toBe(false);
    expect((await balances(savings)).at(-1)).toEqual(["06-10", 30]);
    expect(await undo(savings, "a", "leave_zero")).toBe(true);
    expect((await balances(savings)).at(-1)).toEqual(["06-10", 0]);
  });
});
