// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "@tego/core";
import { and, eq, sql } from "drizzle-orm";

import { type Database } from "./database";
import { holidayCalendars, holidays } from "./schema";

/** An official holiday added by the instance operator before a release includes it (ADR-0018). */
export type OperatorHolidayInput = {
  readonly jurisdictionCode: string;
  readonly calendarKey: string;
  readonly date: IsoDate;
  readonly label: string;
  /** Where it was announced (the decree, an official notice). Required: every date must be traceable. */
  readonly sourceUrl: string;
  readonly note?: string;
};

/** Result of adding an operator holiday. */
export type AddOperatorHolidayResult = "added" | "already_present" | "restored" | "calendar_not_found";

/**
 * Adds an official holiday to a calendar for every household of this instance. Idempotent: adding the same
 * date twice changes nothing; a date previously removed is restored.
 */
export async function addOperatorHoliday(
  db: Database,
  input: OperatorHolidayInput,
): Promise<AddOperatorHolidayResult> {
  return db.transaction(async (transaction) => {
    const [calendar] = await transaction
      .select({ id: holidayCalendars.id })
      .from(holidayCalendars)
      .where(
        and(
          eq(holidayCalendars.jurisdictionCode, input.jurisdictionCode),
          eq(holidayCalendars.calendarKey, input.calendarKey),
        ),
      )
      .limit(1);
    if (calendar === undefined) return "calendar_not_found";

    const [existing] = await transaction
      .select({ id: holidays.id, removedAt: holidays.removedAt })
      .from(holidays)
      .where(and(eq(holidays.calendarId, calendar.id), eq(holidays.holidayDate, input.date)))
      .limit(1);
    const source = { url: input.sourceUrl, ...(input.note === undefined ? {} : { note: input.note }) };

    if (existing === undefined) {
      await transaction.insert(holidays).values({
        calendarId: calendar.id,
        holidayDate: input.date,
        label: input.label,
        origin: "operator",
        source,
      });
      return "added";
    }
    if (existing.removedAt === null) return "already_present";
    await transaction
      .update(holidays)
      .set({
        removedAt: null,
        label: input.label,
        origin: "operator",
        source,
        revision: sql`${holidays.revision} + 1`,
      })
      .where(eq(holidays.id, existing.id));
    return "restored";
  });
}
