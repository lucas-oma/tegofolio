// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate, type IsoDate } from "@tego/core";
import { loadJurisdictionRegistry, type JurisdictionPack } from "@tego/jurisdictions-loader";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addOperatorHoliday } from "./add-operator-holiday";
import { createDatabaseConnection, type DatabaseConnection } from "./database";
import { runMigrations } from "./run-migrations";
import { holidayCalendars, holidays } from "./schema";
import { seedReferenceData } from "./seed-reference-data";

let container: StartedPostgreSqlContainer;
let connection: DatabaseConnection;
let packs: readonly JurisdictionPack[];

function date(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

/** The same packs with one calendar changed, as a new release would ship. */
function withPyHolidays(
  edit: (dates: { date: IsoDate; label: string }[]) => { date: IsoDate; label: string }[],
) {
  return packs.map((pack) =>
    pack.manifest.code !== "py"
      ? pack
      : {
          ...pack,
          calendars: pack.calendars.map((calendar) => ({
            ...calendar,
            holidays: edit([...calendar.holidays]),
          })),
        },
  );
}

async function activeDates(): Promise<string[]> {
  const rows = await connection.db
    .select({ date: holidays.holidayDate })
    .from(holidays)
    .innerJoin(holidayCalendars, eq(holidays.calendarId, holidayCalendars.id))
    .where(and(eq(holidayCalendars.calendarKey, "py_national"), isNull(holidays.removedAt)));
  return rows.map((row) => row.date);
}

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  connection = createDatabaseConnection({
    connectionString: container.getConnectionUri(),
    maxConnections: 2,
  });
  await runMigrations(connection.db);
  const loaded = await loadJurisdictionRegistry({});
  if (!loaded.ok) throw new Error("invalid packs");
  packs = loaded.value;
});

afterAll(async () => {
  await connection.close();
  await container.stop();
});

describe("holiday calendars (ADR-0018)", () => {
  it("loads every pack calendar and is idempotent", async () => {
    const first = await seedReferenceData(connection.db, packs);
    const second = await seedReferenceData(connection.db, packs);
    expect(first.holidayCount).toBeGreaterThan(500);
    expect(second).toEqual({ ...first, removedHolidayCount: 0 });
    expect(await activeDates()).toContain("2026-06-22");
  });

  it("marks dates that leave the pack as removed instead of deleting them", async () => {
    await seedReferenceData(
      connection.db,
      withPyHolidays((dates) => dates.filter(({ date: d }) => d !== "2026-06-22")),
    );
    expect(await activeDates()).not.toContain("2026-06-22");
    const [kept] = await connection.db.select().from(holidays).where(eq(holidays.holidayDate, "2026-06-22"));
    expect(kept?.removedAt).not.toBeNull();
    // The next release brings it back.
    const restored = await seedReferenceData(connection.db, packs);
    expect(restored.removedHolidayCount).toBe(0);
    expect(await activeDates()).toContain("2026-06-22");
  });

  it("keeps operator-added holidays across seeds, and a later release takes them over", async () => {
    const decree = {
      jurisdictionCode: "py",
      calendarKey: "py_national",
      date: date("2026-12-07"),
      label: "Asueto nacional",
      sourceUrl: "https://example.org/decreto",
    };
    expect(await addOperatorHoliday(connection.db, decree)).toBe("added");
    expect(await addOperatorHoliday(connection.db, decree)).toBe("already_present");
    await seedReferenceData(connection.db, packs);
    expect(await activeDates()).toContain("2026-12-07");

    await seedReferenceData(
      connection.db,
      withPyHolidays((dates) => [...dates, { date: date("2026-12-07"), label: "Asueto nacional" }]),
    );
    const [row] = await connection.db.select().from(holidays).where(eq(holidays.holidayDate, "2026-12-07"));
    expect(row).toMatchObject({ origin: "pack", removedAt: null });
    expect(row?.revision).toBeGreaterThan(1);
  });

  it("refuses unknown calendars", async () => {
    expect(
      await addOperatorHoliday(connection.db, {
        jurisdictionCode: "py",
        calendarKey: "nope",
        date: date("2026-12-07"),
        label: "X",
        sourceUrl: "https://example.org",
      }),
    ).toBe("calendar_not_found");
  });
});
