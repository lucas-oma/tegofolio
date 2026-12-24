// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Records an institution's official status for every household of this instance, or undoes a mistaken one.
 * Usage:
 *   pnpm institutions:set-status --jurisdiction py --institution <pack id> --status intervened \
 *     --date 2026-11-03 --source https://… [--note "Resolución N° …"]
 *   pnpm institutions:set-status --retract <event id>
 */
import { parseArgs } from "node:util";

import { createIsoDate, INSTITUTION_STATUSES, parseIsoDate } from "@tego/core";

import { createDatabaseConnection } from "../database";
import { getDatabaseUrl } from "../env";
import { recordOfficialStatus, retractOfficialStatus } from "../record-official-status";

const { values } = parseArgs({
  options: {
    jurisdiction: { type: "string" },
    institution: { type: "string" },
    status: { type: "string" },
    date: { type: "string" },
    source: { type: "string" },
    note: { type: "string" },
    retract: { type: "string" },
  },
});

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const now = new Date();
const today = createIsoDate({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
if (!today.ok) fail("Could not read today's date.");
const asOf = today.value;
const connection = createDatabaseConnection({
  connectionString: getDatabaseUrl(process.env),
  maxConnections: 1,
});
try {
  if (values.retract !== undefined) {
    const result = await retractOfficialStatus(connection.db, { eventId: values.retract, asOf });
    process.stdout.write(`${result}\n`);
    if (result === "not_found") process.exitCode = 1;
  } else {
    const status = INSTITUTION_STATUSES.find((candidate) => candidate === values.status);
    const effectiveDate = parseIsoDate(values.date ?? "");
    if (values.jurisdiction === undefined || values.institution === undefined || !effectiveDate.ok) {
      fail("Required: --jurisdiction, --institution, --status, --date YYYY-MM-DD, --source <https URL>");
    }
    if (status === undefined) fail(`--status must be one of: ${INSTITUTION_STATUSES.join(", ")}`);
    if (!/^https:\/\/\S+$/.test(values.source ?? "")) {
      fail("--source must be the https URL of the official announcement.");
    }
    const result = await recordOfficialStatus(connection.db, {
      jurisdictionCode: values.jurisdiction,
      packKey: values.institution,
      status,
      effectiveDate: effectiveDate.value,
      sourceUrl: values.source ?? "",
      asOf,
      ...(values.note === undefined ? {} : { note: values.note }),
    });
    process.stdout.write(`${"eventId" in result ? `${result.outcome} ${result.eventId}` : result.outcome}\n`);
    if (result.outcome === "institution_not_found") process.exitCode = 1;
  }
} finally {
  await connection.close();
}
