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
    timezoneId: "America/Asuncion",
    trace: "retain-on-failure",
  },
  // Every test runs in every UI language, on desktop and mobile. Labels come from the catalogs (fixtures.ts).
  projects: [
    ...(
      [
        { lang: "es", browserLocale: "es-PY", path: "/es/" },
        { lang: "en", browserLocale: "en-US", path: "/" },
      ] as const
    ).flatMap(({ lang, browserLocale, path }) =>
      (
        [
          ["desktop", devices["Desktop Chrome"]],
          ["mobile", devices["Pixel 7"]],
        ] as const
      ).map(([device, settings]) => ({
        name: `${device}-${lang}`,
        metadata: { lang },
        use: { ...settings, locale: browserLocale, baseURL: `http://localhost:${String(PORT)}${path}` },
      })),
    ),
  ],
  webServer: {
    command: `pnpm exec next start --port ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: toE2eDatabaseUrl(process.env["DATABASE_URL"] ?? "postgres://localhost/tego"),
      // The tests' amounts are in guaraníes; the defaults for new installations are others (ADR-0044).
      DEFAULT_BASE_CURRENCY: "PYG",
      BUSINESS_TIME_ZONE: "America/Asuncion",
      FX_PROVIDER: "off",
      PRICE_PROVIDER: "off",
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      APP_URL: `http://localhost:${PORT}`,
      // Every test signs up from localhost within seconds; the limiter would (correctly) block them.
      AUTH_RATE_LIMIT: "off-for-automated-tests",
    },
  },
});
