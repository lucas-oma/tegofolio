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
import { findDefaultTenantIdForUser } from "./membership-repository";

/** Minimum password length (also shown in the sign-up hint). */
export const MIN_PASSWORD_LENGTH = 12;

/** What a key looks like and how often it can be used (ADR-0040 §1). */
export const API_KEY_PREFIX = "tego_";
export const API_KEY_REQUESTS_PER_MINUTE = 120;
export const MAX_API_KEY_NAME_LENGTH = 50;
const API_KEY_RANDOM_LENGTH = 64;
/** The prefix and a few characters more, kept to recognize a key later. */
const API_KEY_START_LENGTH = API_KEY_PREFIX.length + 4;

/** Wrong passwords allowed when confirming who is at the keyboard, and for how long they count. */
export const PASSWORD_CONFIRMATION_RULE = { max: 5, windowSeconds: 15 * 60 };

/**
 * The library's own addresses for keys, for checking a password and for creating households. Keys are only created and deleted by
 * Tego's page, which asks for the password again and ties each key to one household (ADR-0040 §1).
 */
const DISABLED_PATHS = [
  // Households are only created by Tego, which limits how many a person has (ADR-0040 §5).
  "/organization/create",
  "/api-key/create",
  "/api-key/get",
  "/api-key/list",
  "/api-key/update",
  "/api-key/delete",
  "/api-key/verify",
  "/api-key/delete-all-expired-api-keys",
  "/verify-password",
];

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
    disabledPaths: DISABLED_PATHS,
    user: { modelName: "users" },
    session: { modelName: "authSessions" },
    account: { modelName: "authAccounts" },
    verification: { modelName: "authVerifications" },
    rateLimit: {
      enabled: options.isRateLimitEnabled ?? true,
      storage: "database",
      modelName: "authRateLimits",
      // Old rows are deleted after the longest window, so it has to know about ours (confirm-password.ts).
      customRules: {
        "/verify-password": {
          window: PASSWORD_CONFIRMATION_RULE.windowSeconds,
          max: PASSWORD_CONFIRMATION_RULE.max,
        },
      },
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
            const tenantId = await findDefaultTenantIdForUser(db, session.userId);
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
        // Only through our own services, which check more (ADR-0032 and ADR-0040 §5).
        disableOrganizationDeletion: true,
        schema: {
          organization: { modelName: "tenants" },
          member: { modelName: "tenantMembers" },
          invitation: { modelName: "tenantInvitations" },
        },
      }),
      twoFactor({ schema: { twoFactor: { modelName: "authTwoFactors" } } }),
      apiKey({
        schema: { apikey: { modelName: "apiKeys" } },
        enableMetadata: true,
        requireName: true,
        maximumNameLength: MAX_API_KEY_NAME_LENGTH,
        defaultPrefix: API_KEY_PREFIX,
        defaultKeyLength: API_KEY_RANDOM_LENGTH,
        startingCharactersConfig: { shouldStore: true, charactersLength: API_KEY_START_LENGTH },
        rateLimit: { enabled: true, maxRequests: API_KEY_REQUESTS_PER_MINUTE, timeWindow: 60_000 },
        // A key is never a session: only /api/v1 accepts it (resolve-api-context.ts).
        enableSessionForAPIKeys: false,
      }),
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
