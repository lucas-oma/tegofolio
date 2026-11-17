// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { getServerEnv } from "../../env";
import { getDatabase } from "../database";
import { createAuth, type Auth } from "./create-auth";

let cachedAuth: Auth | undefined;

/** The app's auth service, created on first use from the validated server configuration. */
export function getAuth(): Auth {
  if (cachedAuth === undefined) {
    const env = getServerEnv();
    cachedAuth = createAuth({
      db: getDatabase(),
      secret: env.BETTER_AUTH_SECRET,
      baseUrl: env.BETTER_AUTH_URL,
      cookieIntegration: "next",
      isRateLimitEnabled: env.AUTH_RATE_LIMIT === "on",
    });
  }
  return cachedAuth;
}
