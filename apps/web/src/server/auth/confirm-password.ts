// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, type Result } from "@tego/core";
import { authRateLimits, type Database } from "@tego/db";
import { APIError } from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import { v7 as uuidv7 } from "uuid";

import { type AppError } from "../domain-error-mapping";
import { PASSWORD_CONFIRMATION_RULE, type Auth } from "./create-auth";

/**
 * Asks for the password again before something sensitive, so a browser left open isn't enough. Attempts are
 * counted per person before checking, since the library only limits requests that come from outside.
 */
export async function confirmPassword(
  input: { readonly userId: string; readonly password: string; readonly headers: Headers },
  dependencies: { readonly auth: Auth; readonly db: Database },
): Promise<Result<undefined, AppError>> {
  const { auth, db } = dependencies;
  const key = `confirm-password:${input.userId}`;
  const now = Date.now();
  const isExpired = sql`${authRateLimits.lastRequest} <= ${now - PASSWORD_CONFIRMATION_RULE.windowSeconds * 1000}`;
  const [attempts] = await db
    .insert(authRateLimits)
    .values({ id: uuidv7(), key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: authRateLimits.key,
      set: {
        count: sql`case when ${isExpired} then 1 else ${authRateLimits.count} + 1 end`,
        // Attempts over the limit don't make the wait longer.
        lastRequest: sql`case when ${isExpired} or ${authRateLimits.count} < ${PASSWORD_CONFIRMATION_RULE.max} then ${now} else ${authRateLimits.lastRequest} end`,
      },
    })
    .returning({ count: authRateLimits.count });
  if (attempts === undefined || attempts.count > PASSWORD_CONFIRMATION_RULE.max) {
    return err({ code: "rate_limited" });
  }
  try {
    await auth.api.verifyPassword({ body: { password: input.password }, headers: input.headers });
  } catch (error) {
    if (error instanceof APIError && error.body?.code === "INVALID_PASSWORD")
      return err({ code: "wrong_password" });
    if (error instanceof APIError && error.status === "UNAUTHORIZED") return err({ code: "unauthenticated" });
    throw error;
  }
  await db.delete(authRateLimits).where(eq(authRateLimits.key, key));
  return ok(undefined);
}
