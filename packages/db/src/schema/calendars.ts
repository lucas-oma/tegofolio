// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { checkInValues } from "../check-values";
import { businessDateColumn, idColumn, timestampColumns } from "../columns";
import { users } from "./auth";
import { jurisdictions } from "./reference-data";

/*
 * Business-day calendars (ADR-0018). Shared reference data, not tenant-owned. Packs are the source of each
 * release; the seed upserts them and marks dates that left the pack as removed. Operators can add official
 * holidays between releases (e.g. a decree announced days ahead).
 */

/** One calendar per pack calendar id (e.g. `py_national`). */
export const holidayCalendars = pgTable(
  "holiday_calendars",
  {
    id: idColumn(),
    jurisdictionCode: text()
      .notNull()
      .references(() => jurisdictions.code),
    calendarKey: text().notNull(),
    description: text().notNull(),
    /** ISO days of the week that are never business days (6 = Saturday, 7 = Sunday). */
    weekendDays: jsonb().$type<number[]>().notNull(),
    source: jsonb().notNull(),
    packVersion: text().notNull(),
    ...timestampColumns(),
  },
  (table) => [
    unique("holiday_calendars_jurisdiction_code_calendar_key_unique").on(
      table.jurisdictionCode,
      table.calendarKey,
    ),
  ],
);

/** A non-business day. Removed dates are kept (`removed_at`) so past checks stay explainable. */
export const holidays = pgTable(
  "holidays",
  {
    id: idColumn(),
    calendarId: uuid()
      .notNull()
      .references(() => holidayCalendars.id, { onDelete: "cascade" }),
    holidayDate: businessDateColumn().notNull(),
    label: text().notNull(),
    /** `pack`: from a release; `operator`: added by the instance operator before a release has it. */
    origin: text().notNull(),
    source: jsonb().notNull().default({}),
    /** Increases whenever the row changes, so cached schedules know to recompute. */
    revision: integer().notNull().default(1),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    removedAt: timestamp({ withTimezone: true }),
    ...timestampColumns(),
  },
  (table) => [
    checkInValues("holidays_origin_check", table.origin, ["pack", "operator"]),
    unique("holidays_calendar_id_holiday_date_unique").on(table.calendarId, table.holidayDate),
    index("holidays_calendar_id_active_idx")
      .on(table.calendarId, table.holidayDate)
      .where(sql`${table.removedAt} is null`),
    check("holidays_operator_source_check", sql`${table.origin} = 'pack' or ${table.source} <> '{}'::jsonb`),
  ],
);
