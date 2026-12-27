// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

import { accountResponseSchema } from "../../features/accounts/account-response";
import { activityResponseSchema } from "../../features/activities/activity-response";
import { alertsResponseSchema } from "../../features/alerts/alert-schemas";
import { positionResponseSchema } from "../../features/balances/position-response";
import { householdResponseSchema } from "../../features/households/household-schemas";
import {
  coverageResponseSchema,
  failureSimulationResponseSchema,
} from "../../features/insurance-coverage/coverage-schemas";
import { jurisdictionSchema } from "../../features/jurisdictions/jurisdiction-schemas";
import { netWorthResponseSchema } from "../../features/net-worth/net-worth-response";
import { errorBodySchema } from "./error-body-schema";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, pageSchema } from "./pagination";

/** JSON Schema 2020-12 (what OpenAPI 3.1 uses) from a Zod schema, without the `$schema` marker. */
function toSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema, { io: "output" });
  return jsonSchema;
}

const errorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});

/** A key or a browser session; either gives access to one household. */
const HOUSEHOLD_SECURITY = [{ apiKey: [] }, { session: [] }];

const PAGE_PARAMETERS = [
  {
    name: "cursor",
    in: "query",
    required: false,
    description: "The previous page's nextCursor",
    schema: { type: "string" },
  },
  {
    name: "limit",
    in: "query",
    required: false,
    schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE },
  },
];

/** A `GET` that answers with one of the household's lists or figures. */
const householdOperation = (operation: {
  readonly operationId: string;
  readonly summary: string;
  readonly schema: string;
  readonly isPaginated?: boolean;
  readonly otherErrors?: Readonly<Record<string, ReturnType<typeof errorResponse>>>;
}) => ({
  get: {
    operationId: operation.operationId,
    summary: operation.summary,
    security: HOUSEHOLD_SECURITY,
    ...(operation.isPaginated === true ? { parameters: PAGE_PARAMETERS } : {}),
    responses: {
      "200": {
        description: operation.summary,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${operation.schema}` } } },
      },
      ...(operation.isPaginated === true ? { "400": errorResponse("Invalid query parameters") } : {}),
      "401": errorResponse("Not signed in, or the key is wrong, expired or deleted"),
      "403": errorResponse("Not a member of the household"),
      ...operation.otherErrors,
      "429": errorResponse("Too many requests; wait the seconds in `Retry-After`"),
    },
  },
});

/**
 * The public API's OpenAPI 3.1 document, generated from the same Zod schemas the routes use, so the docs
 * can't drift from the code (CONTRIBUTING §5). Served at `/api/v1/openapi.json`.
 */
export function buildOpenApiDocument(options: { readonly serverUrl: string }) {
  return {
    openapi: "3.1.0",
    info: {
      title: "Tego API",
      version: "1.0.0",
      description:
        "Public, versioned API. Money is `{ amount, currency }` with the amount as a string; dates are YYYY-MM-DD.",
      license: { name: "AGPL-3.0-only", identifier: "AGPL-3.0-only" },
    },
    servers: [{ url: `${options.serverUrl}/api/v1` }],
    components: {
      securitySchemes: {
        apiKey: {
          type: "http",
          scheme: "bearer",
          description: "A key created in the app, under Your data. It opens one household and can only read",
        },
        session: { type: "apiKey", in: "cookie", name: "better-auth.session_token" },
      },
      schemas: {
        Error: toSchema(errorBodySchema),
        Jurisdiction: toSchema(jurisdictionSchema),
        JurisdictionPage: toSchema(pageSchema(jurisdictionSchema)),
        Household: toSchema(householdResponseSchema),
        Coverage: toSchema(coverageResponseSchema),
        FailureSimulation: toSchema(failureSimulationResponseSchema),
        Alerts: toSchema(alertsResponseSchema),
        AccountPage: toSchema(pageSchema(accountResponseSchema)),
        PositionPage: toSchema(pageSchema(positionResponseSchema)),
        ActivityPage: toSchema(pageSchema(activityResponseSchema)),
        NetWorth: toSchema(netWorthResponseSchema),
      },
    },
    paths: {
      "/jurisdictions": {
        get: {
          operationId: "listJurisdictions",
          summary: "List enabled jurisdictions",
          parameters: PAGE_PARAMETERS,
          responses: {
            "200": {
              description: "A page of jurisdictions",
              content: { "application/json": { schema: { $ref: "#/components/schemas/JurisdictionPage" } } },
            },
            "400": errorResponse("Invalid query parameters"),
          },
        },
      },
      "/household": {
        get: {
          operationId: "getHousehold",
          summary: "The signed-in user's active household",
          security: HOUSEHOLD_SECURITY,
          responses: {
            "200": {
              description: "The household",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Household" } } },
            },
            "401": errorResponse("Not signed in, or the key is wrong, expired or deleted"),
            "403": errorResponse("Not a member of the household"),
            "429": errorResponse("Too many requests; wait the seconds in `Retry-After`"),
          },
        },
      },
      "/accounts": householdOperation({
        operationId: "listAccounts",
        summary: "The household's accounts and their owners",
        schema: "AccountPage",
        isPaginated: true,
      }),
      "/positions": householdOperation({
        operationId: "listPositions",
        summary: "What the household has and owes, with its value today",
        schema: "PositionPage",
        isPaginated: true,
      }),
      "/activities": householdOperation({
        operationId: "listActivities",
        summary: "The household's ledger, newest first, corrections included",
        schema: "ActivityPage",
        isPaginated: true,
      }),
      "/net-worth": householdOperation({
        operationId: "getNetWorth",
        summary: "The household's net worth today, in the main currency",
        schema: "NetWorth",
        otherErrors: { "409": errorResponse("An exchange rate is missing; `details.currencies` says which") },
      }),
      "/coverage": {
        get: {
          operationId: "getCoverage",
          summary: "How much of the household's money deposit insurance covers today, and why",
          security: HOUSEHOLD_SECURITY,
          responses: {
            "200": {
              description: "Coverage by institution and person, with the scheme rules applied",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Coverage" } } },
            },
            "401": errorResponse("Not signed in, or the key is wrong, expired or deleted"),
            "403": errorResponse("Not a member of the household"),
            "429": errorResponse("Too many requests; wait the seconds in `Retry-After`"),
          },
        },
      },
      "/coverage/what-if": {
        get: {
          operationId: "simulateFailure",
          summary: "What the household would get back, how and when, if an institution failed today",
          security: HOUSEHOLD_SECURITY,
          parameters: [
            {
              name: "institutionKey",
              in: "query",
              required: true,
              description: "An institutionKey from /coverage",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "The simulation; nothing is stored",
              content: { "application/json": { schema: { $ref: "#/components/schemas/FailureSimulation" } } },
            },
            "400": errorResponse("Missing institutionKey"),
            "401": errorResponse("Not signed in, or the key is wrong, expired or deleted"),
            "403": errorResponse("Not a member of the household"),
            "429": errorResponse("Too many requests; wait the seconds in `Retry-After`"),
            "404": errorResponse("The household has no money at that institution"),
          },
        },
      },
      "/alerts": {
        get: {
          operationId: "listAlerts",
          summary: "The household's open alerts (up to 100), checked against its current data",
          security: HOUSEHOLD_SECURITY,
          responses: {
            "200": {
              description: "Open alerts, unread first",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Alerts" } } },
            },
            "401": errorResponse("Not signed in, or the key is wrong, expired or deleted"),
            "403": errorResponse("Not a member of the household"),
            "429": errorResponse("Too many requests; wait the seconds in `Retry-After`"),
          },
        },
      },
    },
  };
}
