// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { z } from "zod";

const serverEnvSchema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    BETTER_AUTH_SECRET: z.string().min(32, { error: "Use at least 32 random characters" }),
    BETTER_AUTH_URL: z.url(),
    APP_URL: z.url(),
    /** Shared secret that scheduled jobs send as `Authorization: Bearer <secret>`. */
    CRON_SECRET: z.string().min(32, { error: "Use at least 32 random characters" }),
    /** IANA time zone that defines "today" for scheduled jobs (business dates). */
    BUSINESS_TIME_ZONE: z
      .string()
      .default("UTC")
      // "UTC" is valid, but not every runtime lists it.
      .refine((zone) => zone === "UTC" || Intl.supportedValuesOf("timeZone").includes(zone), {
        error: "Unknown IANA time zone",
      }),
    /**
     * Auth rate limiting (sign-in/sign-up attempts). Always on, except in automated browser tests where
     * many accounts sign up from one address within seconds. Never disable it in a real deployment.
     */
    AUTH_RATE_LIMIT: z.enum(["on", "off-for-automated-tests"]).default("on"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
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
      .default("USD"),
    /**
     * Official exchange rates (ADR-0022): `frankfurter` fetches each enabled pack's official rates daily;
     * `off` makes no outbound calls (households enter rates themselves).
     */
    FX_PROVIDER: z.enum(["frankfurter", "off"]).default("frankfurter"),
    /**
     * Automatic prices of shares, funds and coins (ADR-0038). Off by default: whoever runs Tego brings their
     * own key, whose terms decide who may use it.
     */
    PRICE_PROVIDER: z.enum(["alpha_vantage", "off"]).default("off"),
    ALPHA_VANTAGE_API_KEY: z.string().trim().optional(),
    /** What the key allows in a day; some are left for searches. */
    PRICE_DAILY_REQUESTS: z.coerce.number().int().min(1).max(100_000).default(25),
    /** The coverage calculator anyone can open without signing in (ADR-0034). */
    PUBLIC_CALCULATOR: z.enum(["on", "off"]).default("on"),
    /** Frankfurter API root; point it at your own instance to avoid the public one. */
    FRANKFURTER_URL: z.url({ protocol: /^https?$/ }).default("https://api.frankfurter.dev"),
  })
  .refine(({ PRICE_PROVIDER, ALPHA_VANTAGE_API_KEY }) => PRICE_PROVIDER === "off" || ALPHA_VANTAGE_API_KEY, {
    path: ["ALPHA_VANTAGE_API_KEY"],
    error: "Needed for automatic prices, or set PRICE_PROVIDER=off",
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
