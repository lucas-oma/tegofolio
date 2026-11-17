// SPDX-License-Identifier: AGPL-3.0-only
import { type JurisdictionPack } from "@tego/jurisdictions-loader";
import { and, eq, isNull, notInArray, sql } from "drizzle-orm";

import { type Database } from "./database";
import { holidayCalendars, holidays } from "./schema";
import { toJsonValue } from "./to-json-value";

/** A transaction handle (same API as the database). */
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** What a calendar seed changed. */
export type HolidaySeedCounts = { readonly holidayCount: number; readonly removedHolidayCount: number };

/**
 * Loads a pack's calendars without overwriting history (ADR-0018):
 * - new dates are inserted, changed labels updated (and their revision increased);
 * - a pack date that matches an operator-added holiday takes it over (origin becomes `pack`);
 * - pack dates that disappeared from the pack are marked removed, never deleted;
 * - operator-added holidays not in the pack are left untouched.
 * Running it again with the same pack changes nothing.
 */
export async function seedHolidayCalendars(
  transaction: Transaction,
  pack: JurisdictionPack,
): Promise<HolidaySeedCounts> {
  let holidayCount = 0;
  let removedHolidayCount = 0;

  for (const calendar of pack.calendars) {
    const [stored] = await transaction
      .insert(holidayCalendars)
      .values({
        jurisdictionCode: pack.manifest.code,
        calendarKey: calendar.id,
        description: calendar.description,
        weekendDays: [...calendar.weekendDays],
        source: toJsonValue(calendar.source),
        packVersion: pack.manifest.version,
      })
      .onConflictDoUpdate({
        target: [holidayCalendars.jurisdictionCode, holidayCalendars.calendarKey],
        set: {
          description: sql`excluded.description`,
          weekendDays: sql`excluded.weekend_days`,
          source: sql`excluded.source`,
          packVersion: sql`excluded.pack_version`,
        },
      })
      .returning({ id: holidayCalendars.id });
    if (stored === undefined) throw new Error(`Calendar ${calendar.id} upsert returned no row`);

    for (const holiday of calendar.holidays) {
      await transaction
        .insert(holidays)
        .values({
          calendarId: stored.id,
          holidayDate: holiday.date,
          label: holiday.label,
          origin: "pack",
          source: toJsonValue(calendar.source),
        })
        .onConflictDoUpdate({
          target: [holidays.calendarId, holidays.holidayDate],
          set: {
            label: sql`excluded.label`,
            origin: sql`'pack'`,
            source: sql`excluded.source`,
            removedAt: sql`null`,
            revision: sql`case when ${holidays.label} is distinct from excluded.label or ${holidays.removedAt} is not null or ${holidays.origin} <> 'pack' then ${holidays.revision} + 1 else ${holidays.revision} end`,
          },
        });
      holidayCount += 1;
    }

    const packDates = calendar.holidays.map(({ date }) => date);
    const removed = await transaction
      .update(holidays)
      .set({ removedAt: new Date(), revision: sql`${holidays.revision} + 1` })
      .where(
        and(
          eq(holidays.calendarId, stored.id),
          eq(holidays.origin, "pack"),
          isNull(holidays.removedAt),
          packDates.length === 0 ? undefined : notInArray(holidays.holidayDate, packDates),
        ),
      )
      .returning({ id: holidays.id });
    removedHolidayCount += removed.length;
  }

  return { holidayCount, removedHolidayCount };
}
