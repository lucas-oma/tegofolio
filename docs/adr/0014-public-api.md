# ADR-0014: Public API conventions and OpenAPI

- **Status:** accepted
- **Date:** 2026-11-16

## Context

Tego offers a public REST API for users, self-hosters and integrations. It must stay stable, documented
and consistent with the app's own rules (tenant isolation, error codes, money as exact strings).

## Decision

- **Versioned paths:** `/api/v1/*`. A breaking change needs a new version.
- **Route handlers stay thin:** validate input with Zod, resolve the tenant context (when the resource is
  tenant-owned), call a service, and map the `Result` to a response.
- **Responses:**
  - success: the resource, or `{ data, nextCursor }` for lists;
  - errors: `{ error: { code, message, details } }`, with the status from the single error mapping;
  - every response has `x-request-id` (also in the logs) and `cache-control: private, no-store`.
- **Pagination:** cursor-based (`?cursor=&limit=`, default 50, maximum 100) on every list.
- **OpenAPI 3.1 is generated** from the same Zod schemas the routes use, with Zod's built-in JSON Schema
  output. It's served at `/api/v1/openapi.json` and tested so every reference resolves.
- **Authentication:** the session cookie for now. API keys (already supported by the auth tables) are
  enabled for the API in Phase 3, together with rate limits for public endpoints.

## Consequences

- The API description can't drift from validation, because both come from one schema.
- The first endpoints (`/jurisdictions`, `/household`) establish the pattern; feature endpoints follow it.

## Alternatives considered

- **A separate OpenAPI generator library.** Zod 4 already produces JSON Schema 2020-12, which OpenAPI 3.1
  uses directly; another dependency wasn't needed.
- **Hand-written OpenAPI.** It drifts from the code.
