// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

const databaseEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

/** Reads and validates `DATABASE_URL`, failing fast with a clear message when it's missing. */
export function getDatabaseUrl(environment: Readonly<Record<string, string | undefined>>): string {
  const parsed = databaseEnvSchema.safeParse(environment);
  if (!parsed.success) {
    throw new Error("DATABASE_URL is missing or isn't a postgres:// URL. See .env.example.");
  }
  return parsed.data.DATABASE_URL;
}
