// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

import { alertsResponseSchema } from "../../features/alerts/alert-schemas";
import { householdResponseSchema } from "../../features/households/household-schemas";
import {
  coverageResponseSchema,
  failureSimulationResponseSchema,
} from "../../features/insurance-coverage/coverage-schemas";
import { jurisdictionSchema } from "../../features/jurisdictions/jurisdiction-schemas";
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
      },
    },
    paths: {
      "/jurisdictions": {
        get: {
          operationId: "listJurisdictions",
          summary: "List enabled jurisdictions",
          parameters: [
            { name: "cursor", in: "query", required: false, schema: { type: "string" } },
            {
              name: "limit",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE },
            },
          ],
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
          security: [{ session: [] }],
          responses: {
            "200": {
              description: "The household",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Household" } } },
            },
            "401": errorResponse("Not signed in"),
            "403": errorResponse("Not a member of the active household"),
          },
        },
      },
      "/coverage": {
        get: {
          operationId: "getCoverage",
          summary: "How much of the household's money deposit insurance covers today, and why",
          security: [{ session: [] }],
          responses: {
            "200": {
              description: "Coverage by institution and person, with the scheme rules applied",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Coverage" } } },
            },
            "401": errorResponse("Not signed in"),
            "403": errorResponse("Not a member of the active household"),
          },
        },
      },
      "/coverage/what-if": {
        get: {
          operationId: "simulateFailure",
          summary: "What the household would get back, how and when, if an institution failed today",
          security: [{ session: [] }],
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
            "401": errorResponse("Not signed in"),
            "403": errorResponse("Not a member of the active household"),
            "404": errorResponse("The household has no money at that institution"),
          },
        },
      },
      "/alerts": {
        get: {
          operationId: "listAlerts",
          summary: "The household's open alerts (up to 100), checked against its current data",
          security: [{ session: [] }],
          responses: {
            "200": {
              description: "Open alerts, unread first",
              content: { "application/json": { schema: { $ref: "#/components/schemas/Alerts" } } },
            },
            "401": errorResponse("Not signed in"),
            "403": errorResponse("Not a member of the active household"),
          },
        },
      },
    },
  };
}
