// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig, devices } from "@playwright/test";

import { toE2eDatabaseUrl } from "./e2e/e2e-database-url";

const PORT = 3200;

/**
 * End-to-end tests for critical flows, against a production build (`pnpm build` first). They run against
 * their own database (DATABASE_URL's name + `_e2e`), recreated by `pnpm test:e2e` before every run, and
 * with official exchange rates off, so results never depend on development data or the network.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: process.env["CI"] !== undefined,
  retries: process.env["CI"] === undefined ? 0 : 1,
  reporter: process.env["CI"] === undefined ? "list" : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "es-PY",
    timezoneId: "America/Asuncion",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `pnpm exec next start --port ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: toE2eDatabaseUrl(process.env["DATABASE_URL"] ?? "postgres://localhost/tego"),
      FX_PROVIDER: "off",
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      APP_URL: `http://localhost:${PORT}`,
      // Every test signs up from localhost within seconds; the limiter would (correctly) block them.
      AUTH_RATE_LIMIT: "off-for-automated-tests",
    },
  },
});
