// SPDX-License-Identifier: AGPL-3.0-only
import { apiKey } from "@better-auth/api-key";
import { parseEntityId } from "@tego/core";
import { authSchema, householdMembers, type Database } from "@tego/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins/organization";
import { twoFactor } from "better-auth/plugins/two-factor";
import { v7 as uuidv7 } from "uuid";

import { recordAuditEvent } from "../audit/audit-repository";
import { findFirstTenantIdForUser } from "./membership-repository";

/** Minimum password length (also shown in the sign-up hint). */
export const MIN_PASSWORD_LENGTH = 12;

/** Settings the auth instance needs; passed in so tests can use their own database. */
export type CreateAuthOptions = {
  readonly db: Database;
  readonly secret: string;
  readonly baseUrl: string;
  /** `next` sets cookies through Next.js server actions; `none` is for scripts and tests. */
  readonly cookieIntegration: "next" | "none";
  /** Off only for automated browser tests (AUTH_RATE_LIMIT). */
  readonly isRateLimitEnabled?: boolean;
};

/**
 * Builds the authentication service: email + password, households as organizations (ADR-0008), 2FA and
 * API keys. Table names follow our conventions and don't collide with domain tables (financial
 * `accounts` are not auth accounts).
 */
export function createAuth(options: CreateAuthOptions) {
  const { db } = options;

  const auth = betterAuth({
    appName: "Tego",
    secret: options.secret,
    baseURL: options.baseUrl,
    database: drizzleAdapter(db, { provider: "pg", schema: authSchema, transaction: true }),
    emailAndPassword: { enabled: true, minPasswordLength: MIN_PASSWORD_LENGTH },
    user: { modelName: "users" },
    session: { modelName: "authSessions" },
    account: { modelName: "authAccounts" },
    verification: { modelName: "authVerifications" },
    rateLimit: {
      enabled: options.isRateLimitEnabled ?? true,
      storage: "database",
      modelName: "authRateLimits",
    },
    advanced: {
      database: { generateId: () => uuidv7() },
      useSecureCookies: options.baseUrl.startsWith("https://"),
    },
    databaseHooks: {
      user: {
        create: {
          // Every new user gets their own household right away (see "households created automatically").
          after: async (user) => {
            const household = await auth.api.createOrganization({
              body: { name: user.name, slug: `household-${uuidv7()}`, userId: user.id },
            });
            // The owner is also the household's first member (a person whose assets are tracked).
            const tenantId = parseEntityId("tenant", household.id);
            if (!tenantId.ok) {
              throw new Error("Household creation returned no valid id");
            }
            await db
              .insert(householdMembers)
              .values({ tenantId: tenantId.value, displayName: user.name, userId: user.id });
          },
        },
      },
      session: {
        create: {
          // New sessions start in the user's household, so every request has an active tenant.
          before: async (session) => {
            const tenantId = await findFirstTenantIdForUser(db, session.userId);
            return { data: { ...session, activeOrganizationId: tenantId ?? null } };
          },
        },
      },
    },
    hooks: {
      after: createAuthMiddleware(async (context) => {
        const action = AUDITED_PATHS[context.path];
        const userId = context.context.newSession?.user.id ?? context.context.session?.user.id;
        if (action !== undefined && userId !== undefined) {
          await recordAuditEvent(db, { tenantId: null, userId, action });
        }
      }),
    },
    plugins: [
      organization({
        // Only example households can be deleted, through their own service (ADR-0032).
        disableOrganizationDeletion: true,
        schema: {
          organization: { modelName: "tenants" },
          member: { modelName: "tenantMembers" },
          invitation: { modelName: "tenantInvitations" },
        },
      }),
      twoFactor({ schema: { twoFactor: { modelName: "authTwoFactors" } } }),
      apiKey({ schema: { apikey: { modelName: "apiKeys" } } }),
      ...(options.cookieIntegration === "next" ? [nextCookies()] : []),
    ],
  });

  return auth;
}

/** The auth service type, for code that receives it as a parameter. */
export type Auth = ReturnType<typeof createAuth>;

/** Auth endpoints that are written to the audit log, and the action recorded for each. */
const AUDITED_PATHS: Readonly<Record<string, string>> = {
  "/sign-up/email": "auth_sign_up",
  "/sign-in/email": "auth_sign_in",
  "/sign-out": "auth_sign_out",
};
