// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Operational tooling: migrations and reference-data seeding. It's a separate entry point
 * (`@tego/db/tooling`) so the web app never bundles migration files or the pack loader.
 */
export { MIGRATIONS_DIRECTORY, runMigrations } from "./run-migrations";
export { seedReferenceData, type SeedReferenceDataSummary } from "./seed-reference-data";
export {
  addOperatorHoliday,
  type AddOperatorHolidayResult,
  type OperatorHolidayInput,
} from "./add-operator-holiday";
export { seedHolidayCalendars, type HolidaySeedCounts } from "./seed-holiday-calendars";
export {
  recordOfficialStatus,
  retractOfficialStatus,
  type OfficialStatusInput,
  type RecordOfficialStatusResult,
} from "./record-official-status";
