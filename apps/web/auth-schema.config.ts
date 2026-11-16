// SPDX-License-Identifier: AGPL-3.0-only
// Used only by `pnpm auth:generate` to (re)generate packages/db/src/schema/auth.ts. It mirrors the
// plugins and table names of src/server/auth/create-auth.ts without hooks or a live database.
import { apiKey } from "@better-auth/api-key";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins/organization";
import { twoFactor } from "better-auth/plugins/two-factor";
import { drizzle } from "drizzle-orm/node-postgres";

export const auth = betterAuth({
  database: drizzleAdapter(drizzle("postgres://unused@localhost/unused"), { provider: "pg" }),
  emailAndPassword: { enabled: true },
  user: { modelName: "users" },
  session: { modelName: "authSessions" },
  account: { modelName: "authAccounts" },
  verification: { modelName: "authVerifications" },
  rateLimit: { enabled: true, storage: "database", modelName: "authRateLimits" },
  advanced: { database: { generateId: false } },
  plugins: [
    organization({
      schema: {
        organization: { modelName: "tenants" },
        member: { modelName: "tenantMembers" },
        invitation: { modelName: "tenantInvitations" },
      },
    }),
    twoFactor({ schema: { twoFactor: { modelName: "authTwoFactors" } } }),
    apiKey({ schema: { apikey: { modelName: "apiKeys" } } }),
  ],
});
