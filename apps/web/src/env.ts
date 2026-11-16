// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  BETTER_AUTH_SECRET: z.string().min(32, { message: "Use at least 32 random characters" }),
  BETTER_AUTH_URL: z.url(),
  APP_URL: z.url(),
  ENABLED_JURISDICTIONS: z
    .string()
    .default("py,us")
    .transform((value) =>
      value
        .split(",")
        .map((code) => code.trim())
        .filter((code) => code !== ""),
    )
    .pipe(z.array(z.string().regex(/^[a-z]{2}$/)).min(1)),
  DEFAULT_BASE_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default("PYG"),
});

/** Validated server configuration. */
export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | undefined;

/**
 * Validates server environment variables once and returns them. It throws at startup (from
 * `instrumentation.ts`) when anything is missing or invalid, naming the variables but never their values.
 */
export function getServerEnv(): ServerEnv {
  if (cachedEnv !== undefined) return cachedEnv;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid server configuration (see .env.example):\n- ${problems.join("\n- ")}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}
