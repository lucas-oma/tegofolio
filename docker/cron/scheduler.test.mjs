// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { isDue, loadJobs, parseDailySchedule } from "./scheduler.mjs";

test("parses daily schedules and rejects anything else", () => {
  assert.deepEqual(parseDailySchedule("30 4 * * *"), { minute: 30, hour: 4 });
  assert.throws(() => parseDailySchedule("*/5 * * * *"));
  assert.throws(() => parseDailySchedule("61 4 * * *"));
});

test("is due only at the scheduled UTC minute", () => {
  const schedule = parseDailySchedule("30 4 * * *");
  assert.equal(isDue(schedule, new Date("2026-11-16T04:30:10Z")), true);
  assert.equal(isDue(schedule, new Date("2026-11-16T04:31:00Z")), false);
});

test("the committed schedule file is valid", () => {
  const jobs = loadJobs(fileURLToPath(new URL("../../apps/web/vercel.json", import.meta.url)));
  assert.deepEqual(
    jobs.map(({ path }) => path),
    ["/api/cron/fx", "/api/cron/prices", "/api/cron/accruals", "/api/cron/reconcile", "/api/cron/exposure"],
  );
});
