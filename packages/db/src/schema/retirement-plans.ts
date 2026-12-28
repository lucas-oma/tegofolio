// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { check, integer, numeric, pgTable } from "drizzle-orm/pg-core";

import {
  currencyCheck,
  currencyColumn,
  moneyAmountColumn,
  tenantIdColumn,
  timestampColumns,
} from "../columns";
import { tenants } from "./auth";

const fraction = () => numeric({ precision: 28, scale: 10 });

/**
 * What a household assumes about its retirement, one per household (ADR-0041 §5). Results aren't saved: they're
 * worked out from it and today's money. Yearly amounts are in the money of the day it was saved.
 */
export const retirementPlans = pgTable(
  "retirement_plans",
  {
    tenantId: tenantIdColumn()
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** The first year without working, and the last one the money has to cover. */
    retirementYear: integer().notNull(),
    lastYear: integer().notNull(),
    /** Of every amount. */
    currency: currencyColumn().notNull(),
    yearlySpending: moneyAmountColumn().notNull(),
    /** Once retired, such as a pension. */
    yearlyIncome: moneyAmountColumn().notNull(),
    monthlySaving: moneyAmountColumn().notNull(),
    /** Yearly, as fractions (0.06 is 6%): the average return, how much it varies, and inflation. */
    annualReturn: fraction().notNull(),
    annualVolatility: fraction().notNull(),
    inflation: fraction().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    check(
      "retirement_plans_years_check",
      sql`${table.retirementYear} between 1900 and 2200 and ${table.lastYear} >= ${table.retirementYear} and ${table.lastYear} <= 2300`,
    ),
    check(
      "retirement_plans_amounts_check",
      sql`${table.yearlySpending} > 0 and ${table.yearlyIncome} >= 0 and ${table.monthlySaving} >= 0`,
    ),
    check(
      "retirement_plans_rates_check",
      sql`${table.annualReturn} > -1 and ${table.annualReturn} < 1 and ${table.annualVolatility} >= 0 and ${table.annualVolatility} < 1 and ${table.inflation} > -1 and ${table.inflation} < 1`,
    ),
    currencyCheck("retirement_plans_currency_check", table.currency),
  ],
);
