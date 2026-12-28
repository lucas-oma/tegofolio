// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { check, index, numeric, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import {
  businessDateColumn,
  currencyCheck,
  currencyColumn,
  idColumn,
  moneyAmountColumn,
  tenantIdColumn,
  timestampColumns,
} from "../columns";
import { tenants } from "./auth";
import { accounts } from "./ledger";

/** Something a household saves for: how much and by when (ADR-0041 §4). Deleting one changes no money. */
export const goals = pgTable(
  "goals",
  {
    id: idColumn(),
    tenantId: tenantIdColumn().references(() => tenants.id, { onDelete: "cascade" }),
    name: text().notNull(),
    targetAmount: moneyAmountColumn().notNull(),
    currency: currencyColumn().notNull(),
    targetDate: businessDateColumn().notNull(),
    /** What the household expects its money to earn a year, as a fraction (0.06 is 6%), if it said so. */
    annualReturn: numeric({ precision: 28, scale: 10 }),
    ...timestampColumns(),
  },
  (table) => [
    check("goals_name_check", sql`btrim(${table.name}) <> '' and char_length(${table.name}) <= 80`),
    check("goals_target_amount_check", sql`${table.targetAmount} > 0`),
    check("goals_annual_return_check", sql`${table.annualReturn} >= 0 and ${table.annualReturn} < 1`),
    currencyCheck("goals_currency_check", table.currency),
    // Starts with the tenant, so it's also the index to list a household's goals.
    unique("goals_tenant_id_name_unique").on(table.tenantId, table.name),
  ],
);

/**
 * Which accounts count toward a goal, and how much of each. An account's parts can't pass 100% between all
 * goals: the service checks it with the account locked, because it involves several rows.
 */
export const goalAccounts = pgTable(
  "goal_accounts",
  {
    id: idColumn(),
    tenantId: tenantIdColumn().references(() => tenants.id, { onDelete: "cascade" }),
    goalId: uuid()
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    accountId: uuid()
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** Of the household's part of the account. */
    percent: moneyAmountColumn().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    check("goal_accounts_percent_check", sql`${table.percent} > 0 and ${table.percent} <= 100`),
    unique("goal_accounts_goal_id_account_id_unique").on(table.goalId, table.accountId),
    index("goal_accounts_tenant_id_idx").on(table.tenantId),
    index("goal_accounts_account_id_idx").on(table.accountId),
  ],
);
