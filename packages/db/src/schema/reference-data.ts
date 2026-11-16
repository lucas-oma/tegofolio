// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";

import {
  businessDateColumn,
  currencyCheck,
  currencyColumn,
  idColumn,
  moneyAmountColumn,
  timestampColumns,
} from "../columns";

/*
 * Reference data copied from the jurisdiction packs by the seed loader (ADR-0006). It isn't
 * tenant-owned: every household sees the same official rules. Each coverage number will point at a
 * scheme version row and its rules hash, so it stays traceable even if a pack is later corrected.
 */

/** One row per enabled jurisdiction pack. */
export const jurisdictions = pgTable(
  "jurisdictions",
  {
    code: text().primaryKey(),
    currency: currencyColumn().notNull(),
    defaultLocale: text().notNull(),
    packVersion: text().notNull(),
    status: text().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    check("jurisdictions_code_check", sql`${table.code} ~ '^[a-z]{2}$'`),
    currencyCheck("jurisdictions_currency_check", table.currency),
    check("jurisdictions_status_check", sql`${table.status} in ('draft', 'beta', 'stable')`),
  ],
);

/** A deposit-insurance or investor-protection scheme (e.g. `PY-FGD`). */
export const insuranceSchemes = pgTable(
  "insurance_schemes",
  {
    id: text().primaryKey(),
    jurisdictionCode: text()
      .notNull()
      .references(() => jurisdictions.code),
    name: text().notNull(),
    law: text().notNull(),
    administrator: text().notNull(),
    source: jsonb().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    check("insurance_schemes_id_check", sql`${table.id} ~ '^[A-Z]{2}-[A-Z0-9]+$'`),
    index("insurance_schemes_jurisdiction_code_idx").on(table.jurisdictionCode),
  ],
);

/** One complete version of a scheme's rules (ADR-0007), stored as validated JSON. */
export const insuranceSchemeVersions = pgTable(
  "insurance_scheme_versions",
  {
    id: idColumn(),
    schemeId: text()
      .notNull()
      .references(() => insuranceSchemes.id),
    effectiveFrom: businessDateColumn().notNull(),
    effectiveTo: businessDateColumn(),
    /** The version's rules, with decimals as strings. */
    rules: jsonb().notNull(),
    /** SHA-256 of the canonical JSON of `rules`; changes whenever the rules change. */
    rulesHash: text().notNull(),
    packVersion: text().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    unique("insurance_scheme_versions_scheme_id_effective_from_unique").on(
      table.schemeId,
      table.effectiveFrom,
    ),
    check(
      "insurance_scheme_versions_effective_range_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

/** A time-bounded override of a scheme (e.g. an emergency declaration of full coverage). */
export const insuranceSchemeOverrides = pgTable(
  "insurance_scheme_overrides",
  {
    id: idColumn(),
    schemeId: text()
      .notNull()
      .references(() => insuranceSchemes.id),
    /** The override's id inside the pack. */
    overrideKey: text().notNull(),
    type: text().notNull(),
    effectiveFrom: businessDateColumn().notNull(),
    effectiveTo: businessDateColumn(),
    rules: jsonb().notNull(),
    rulesHash: text().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    unique("insurance_scheme_overrides_scheme_id_override_key_unique").on(table.schemeId, table.overrideKey),
    check("insurance_scheme_overrides_type_check", sql`${table.type} in ('full_coverage', 'cap_override')`),
    check(
      "insurance_scheme_overrides_effective_range_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

/** One effective-dated value of a parameter series (e.g. a minimum wage used by a cap). */
export const parameterValues = pgTable(
  "parameter_values",
  {
    id: idColumn(),
    seriesId: text().notNull(),
    jurisdictionCode: text()
      .notNull()
      .references(() => jurisdictions.code),
    effectiveFrom: businessDateColumn().notNull(),
    effectiveTo: businessDateColumn(),
    amount: moneyAmountColumn().notNull(),
    currency: currencyColumn().notNull(),
    source: jsonb().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    unique("parameter_values_series_id_effective_from_unique").on(table.seriesId, table.effectiveFrom),
    index("parameter_values_jurisdiction_code_idx").on(table.jurisdictionCode),
    currencyCheck("parameter_values_currency_check", table.currency),
    check(
      "parameter_values_effective_range_check",
      sql`${table.effectiveTo} is null or ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);
