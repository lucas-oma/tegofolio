// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "drizzle-kit";

// Only `generate` (SQL migration files) is used; migrations are applied by `pnpm db:migrate`.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  casing: "snake_case",
  strict: true,
});
