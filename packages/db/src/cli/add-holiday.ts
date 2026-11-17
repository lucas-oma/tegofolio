// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Adds an official holiday announced before a Tego release includes it (e.g. a decree days ahead).
 * Usage:
 *   pnpm holidays:add --jurisdiction py --calendar py_national --date 2026-12-07 \
 *     --label "Asueto nacional" --source https://… [--note "Decreto N° …"]
 */
import { parseArgs } from "node:util";

import { parseIsoDate } from "@tego/core";

import { addOperatorHoliday } from "../add-operator-holiday";
import { createDatabaseConnection } from "../database";
import { getDatabaseUrl } from "../env";

const { values } = parseArgs({
  options: {
    jurisdiction: { type: "string" },
    calendar: { type: "string" },
    date: { type: "string" },
    label: { type: "string" },
    source: { type: "string" },
    note: { type: "string" },
  },
});

const date = parseIsoDate(values.date ?? "");
const source = values.source ?? "";
if (
  values.jurisdiction === undefined ||
  values.calendar === undefined ||
  values.label === undefined ||
  !date.ok
) {
  process.stderr.write(
    "Required: --jurisdiction, --calendar, --date YYYY-MM-DD, --label, --source <https URL>\n",
  );
  process.exit(1);
}
if (!/^https:\/\/\S+$/.test(source)) {
  process.stderr.write("--source must be the https URL of the official announcement.\n");
  process.exit(1);
}

const connection = createDatabaseConnection({
  connectionString: getDatabaseUrl(process.env),
  maxConnections: 1,
});
try {
  const result = await addOperatorHoliday(connection.db, {
    jurisdictionCode: values.jurisdiction,
    calendarKey: values.calendar,
    date: date.value,
    label: values.label,
    sourceUrl: source,
    ...(values.note === undefined ? {} : { note: values.note }),
  });
  process.stdout.write(`${result}\n`);
  if (result === "calendar_not_found") process.exitCode = 1;
} finally {
  await connection.close();
}
