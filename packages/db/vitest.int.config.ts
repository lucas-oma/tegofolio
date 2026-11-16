// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vitest/config";

// Integration tests run against a real Postgres started by Testcontainers (Docker required).
export default defineConfig({
  test: {
    include: ["src/**/*.int.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
});
