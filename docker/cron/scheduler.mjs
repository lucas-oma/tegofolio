// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Self-hosted scheduler: calls the app's /api/cron/* endpoints on the schedules in vercel.json, the same
 * file the cloud scheduler uses, so both editions run identical jobs (ADR-0013). Times are UTC.
 *
 * Environment: TEGO_URL (e.g. http://web:3000), CRON_SECRET, SCHEDULE_FILE (default ./vercel.json).
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Parses a daily schedule `"<minute> <hour> * * *"`; other forms are rejected so nothing runs silently. */
export function parseDailySchedule(expression) {
  const match = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(expression.trim());
  if (match === null) throw new Error(`Unsupported schedule "${expression}"; use "<minute> <hour> * * *"`);
  const minute = Number(match[1]);
  const hour = Number(match[2]);
  if (minute > 59 || hour > 23) throw new Error(`Out-of-range schedule "${expression}"`);
  return { minute, hour };
}

/** Whether a daily schedule is due at `date` (UTC, minute precision). */
export function isDue(schedule, date) {
  return date.getUTCHours() === schedule.hour && date.getUTCMinutes() === schedule.minute;
}

/** Reads and validates the schedule file. */
export function loadJobs(schedulePath) {
  const { crons } = JSON.parse(readFileSync(schedulePath, "utf8"));
  return crons.map(({ path, schedule }) => ({ path, schedule: parseDailySchedule(schedule) }));
}

function log(fields) {
  process.stdout.write(
    `${JSON.stringify({ time: new Date().toISOString(), service: "tego-cron", ...fields })}\n`,
  );
}

async function main() {
  const baseUrl = process.env.TEGO_URL;
  const secret = process.env.CRON_SECRET;
  if (!baseUrl || !secret) throw new Error("TEGO_URL and CRON_SECRET are required");
  const jobs = loadJobs(process.env.SCHEDULE_FILE ?? "./vercel.json");
  log({ msg: "scheduler started", jobs: jobs.map(({ path }) => path) });

  let lastMinute = "";
  setInterval(async () => {
    const now = new Date();
    const minuteKey = now.toISOString().slice(0, 16);
    if (minuteKey === lastMinute) return;
    lastMinute = minuteKey;
    for (const job of jobs.filter(({ schedule }) => isDue(schedule, now))) {
      try {
        const response = await fetch(new URL(job.path, baseUrl), {
          headers: { authorization: `Bearer ${secret}` },
        });
        log({ msg: "cron job called", path: job.path, status: response.status });
      } catch (error) {
        log({
          msg: "cron job call failed",
          path: job.path,
          errorName: error instanceof Error ? error.name : "unknown",
        });
      }
    }
  }, 15_000);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
