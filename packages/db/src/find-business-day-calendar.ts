// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";

import { createBusinessDayCalendar, parseIsoDate, type BusinessDayCalendar, type IsoDate } from "@tego/core";
import { and, asc, eq, isNull } from "drizzle-orm";

import { type Database } from "./database";
import { type CalendarReference } from "./instrument-terms/fixed-rate-terms";
import { holidayCalendars, holidays } from "./schema";

/** A calendar ready for the engine, plus a fingerprint that changes whenever its active days change. */
export type LoadedBusinessDayCalendar = {
  readonly calendar: BusinessDayCalendar;
  /** SHA-256 of the weekend days and active holiday dates (ADR-0020). */
  readonly fingerprint: string;
};

/** Loads a pack calendar's weekend days and active (not removed) holidays. Shared reference data. */
export async function findBusinessDayCalendar(
  db: Database,
  reference: CalendarReference,
): Promise<LoadedBusinessDayCalendar | undefined> {
  const [calendar] = await db
    .select({ id: holidayCalendars.id, weekendDays: holidayCalendars.weekendDays })
    .from(holidayCalendars)
    .where(
      and(
        eq(holidayCalendars.jurisdictionCode, reference.jurisdictionCode),
        eq(holidayCalendars.calendarKey, reference.calendarKey),
      ),
    )
    .limit(1);
  if (calendar === undefined) return undefined;

  const rows = await db
    .select({ date: holidays.holidayDate })
    .from(holidays)
    .where(and(eq(holidays.calendarId, calendar.id), isNull(holidays.removedAt)))
    .orderBy(asc(holidays.holidayDate));
  const dates: IsoDate[] = [];
  for (const { date } of rows) {
    const parsed = parseIsoDate(date);
    if (parsed.ok) dates.push(parsed.value);
  }
  const weekendDays = [...calendar.weekendDays].sort();
  return {
    calendar: createBusinessDayCalendar({ weekendDays, holidays: dates }),
    fingerprint: createHash("sha256").update(JSON.stringify({ weekendDays, dates })).digest("hex"),
  };
}
