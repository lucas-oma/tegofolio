// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";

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
import { accounts, householdMembers } from "./ledger";

/**
 * What someone put in an account with a yearly limit, to know how much room they have left (ADR-0041 §6). It's a
 * note next to the ledger: it changes no balance, so a mistaken one is deleted.
 */
export const contributions = pgTable(
  "contributions",
  {
    id: idColumn(),
    tenantId: tenantIdColumn().references(() => tenants.id, { onDelete: "cascade" }),
    accountId: uuid()
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** Whose limit it uses. */
    householdMemberId: uuid()
      .notNull()
      .references(() => householdMembers.id, { onDelete: "cascade" }),
    contributedOn: businessDateColumn().notNull(),
    /** The year whose limit it uses: some countries let the first months of a year count for the one before. */
    limitYear: integer().notNull(),
    amount: moneyAmountColumn().notNull(),
    currency: currencyColumn().notNull(),
    note: text(),
    ...timestampColumns(),
  },
  (table) => [
    check("contributions_amount_check", sql`${table.amount} > 0`),
    check(
      "contributions_limit_year_check",
      sql`${table.limitYear} between extract(year from ${table.contributedOn}) - 1 and extract(year from ${table.contributedOn})`,
    ),
    currencyCheck("contributions_currency_check", table.currency),
    index("contributions_tenant_id_limit_year_idx").on(table.tenantId, table.limitYear),
    index("contributions_account_id_idx").on(table.accountId),
    index("contributions_household_member_id_idx").on(table.householdMemberId),
  ],
);
