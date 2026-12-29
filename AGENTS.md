# AGENTS.md

Instructions for AI coding agents working in this repository. Read them at the start of every session.
**`CONTRIBUTING.md` is the full rulebook.** This file covers what matters most and how to work.

## What this is

**Tego** (repo `tegofolio`, package scope `@tego/*`) is an open-source (AGPL-3.0), self-hostable portfolio
and net-worth tracker. Fixed income and bank deposits are first-class citizens, and it knows how much of
your money **deposit insurance covers** at each institution, and what happens when an institution fails.
For classic portfolio and planning features, Wealthfolio is the product reference (ideas only, see rule 9).
It's for people anywhere. Country rules are data packs: Paraguay (`py`) and the United States (`us`) so far.

## Stack (decided; deviations need an ADR and the owner's approval)

pnpm + Turborepo · Next.js App Router (`apps/web`; route handlers = public REST `/api/v1/*`, cron routes
`/api/cron/*`) · PostgreSQL via Drizzle · Better Auth (organizations = tenants/households) · Zod ·
decimal.js · Tailwind + shadcn/ui · Recharts · next-intl · Vitest + fast-check + Playwright.
Supabase is **only a Postgres host**: no Supabase Auth, Storage, Edge Functions, Realtime, or RLS logic.

## Layout

```
apps/web/                      Next.js UI + API; services in src/server/services/* and src/features/<feature>/
packages/core/                 pure TS financial engine, no I/O, country-agnostic
packages/db/                   Drizzle schema, migrations, seed loader
packages/jurisdictions/schema  Zod schemas for pack YAML
packages/jurisdictions/loader  load + validate packs
packages/jurisdictions/<cc>/   country packs (py, us): data + thin providers only
packages/providers/            provider interfaces + generic free providers
docs/adr/                      architecture decision records
```

## Hard rules (don't break these without asking)

1. **No floats for money.** Use `Money { amount: Decimal, currency }`, `NUMERIC` in the DB, and minor units
   from ISO 4217 (PYG = 0). Round only at explicit boundaries, half-even.
2. **`packages/core` is pure and country-agnostic.** No I/O, env, DB, React, or `Date.now()`; pass
   `asOf: IsoDate`. No `PY`/`FGD`/`CDA`-style identifiers in core. Country rules are pack **data**.
3. **Never invent regulatory numbers.** Every rule value in a pack has a `source:`. If a value is
   unconfirmed, mark it `TODO_verify`.
4. **Tests first for financial logic.** Use reference cases with known answers, fast-check invariants, and
   golden tests per pack. **Never weaken a test to make it pass.** If a test is wrong, say why.
5. **Tenant isolation:** every tenant-owned table has `tenant_id`, and every repository function takes
   `tenantId` first. Every service call checks authorization.
6. **The ledger is append-only.** Corrections are a reversal plus a new entry. Migrations are forward-only,
   and merged migrations are never edited.
7. **English code, localized product.** Identifiers, comments, and commits are in English. No hard-coded
   user-facing strings: everything goes through next-intl (`en` is the default locale). Local names like
   "CDA" exist only as pack data or translations.
8. **Thin edges.** Validate external input with Zod at the edge. No business logic in components, route
   handlers, or server actions; they call services. Services return `Result<T, DomainError>`.
9. **Clean room.** Never copy code, schemas, or assets from Wealthfolio, Ghostfolio, or any other AGPL
   project. Take ideas only. **Never mention other products, competitors, or brands** in code, code
   comments, commit messages, ADRs, or user-facing copy. Describe the behavior itself, not where the
   idea came from. (This file and `CONTRIBUTING.md` are the only places such names appear.)
10. **Licenses.** Only AGPL-compatible dependencies. New source files get
    `// SPDX-License-Identifier: AGPL-3.0-only`.
11. **No investment advice.** Show data and math, never _where_ to move money.
12. **Self-host parity and privacy.** No Vercel or Supabase SDKs in core or services. No third-party
    analytics in self-host, and error tracking is opt-in. The app works offline except for optional
    price and FX providers.
13. **Deterministic simulations.** Monte Carlo and what-if code take a seeded RNG as input, never
    `Math.random()`, the same way time comes in as `asOf`.

## TypeScript essentials

Strict mode plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. No `any`, no `!`, no `as`
except after Zod parsing. Use branded ids and value types (`AccountId`, `IsoDate`, `Rate` as a fraction).
Use discriminated unions, not `enum`, with `assertNever` in switches. Named exports only, except where
Next.js requires a default export.

## Naming

Follow `CONTRIBUTING.md` §16, especially the **domain glossary** (`institution`, not bank/entity;
`position`, not holding; `activity`, not transaction; `covered`/`uncovered`, not insured; `cap`, not
limit; `asOf`, not now/today). Use verb-first function names (`calculate*`, `generate*`, `evaluate*`,
`find*`, `record*`…). kebab-case files, snake_case DB columns and union values, camelCase in TS and the
API. If you introduce a new domain term, add it to the glossary in the same change.

## UI work

- Browser tests (`apps/web/e2e`) never hard-code UI text, amounts or dates: use the `t()`, `fmt` and
  `matchCount()` fixtures from `e2e/fixtures.ts`. Each test runs in every language on desktop and mobile
  (ADR-0026).

Read `docs/design-system.md` before building any screen or component. Use tokens only (no hex values in
components). Fill colors are for graphics, and `*-foreground` colors are for text. Every color pair must
meet WCAG AA.

## How to work

- Work in the phases from the project brief. The brief is private and not in the repo; ask the owner for
  it if you don't have it. Before writing code in a phase, write a short ADR-style design note.
- **Stop and ask** at CHECKPOINTs, and before any change that touches the core data model, the scheme rule
  schema, the license, or security boundaries.
- Prefer boring, proven solutions. When you're unsure, choose the simpler design and note the trade-off.
- An ADR (`docs/adr/`) is required for significant new dependencies, core model schema changes, scheme rule
  schema changes, or any deviation from the brief.
- Keep PRs small (under about 400 lines). Use Conventional Commits (`feat(core): ...`) and
  `<type>/<short-kebab>` branches.
- These are strong defaults, not dogma. If breaking one clearly pays off, say so and explain why instead
  of breaking it quietly.

## Commands

```sh
pnpm install                     # dependencies (pnpm via corepack)
pnpm lint && pnpm typecheck      # must pass with zero warnings
pnpm test                        # unit tests; core coverage >= 90%
pnpm test:int                    # integration tests against real Postgres (Docker)
pnpm packs:validate              # jurisdiction packs
pnpm verification:generate       # after changing any todo_verify / source
pnpm db:up && pnpm db:migrate && pnpm db:seed   # local database
pnpm db:generate                 # new migration after a schema change (never edit merged ones)
pnpm guide:compile               # after changing docs/how-it-works*.md (the /docs pages)
pnpm tokens:generate             # after changing packages/ui/src/tokens.ts
pnpm messages:check && pnpm spdx:check && pnpm licenses:check
pnpm --filter @tego/web build && pnpm --filter @tego/web test:e2e   # browser tests (needs DB + .env)
docker compose -f docker/docker-compose.yml up -d --build --wait     # self-host stack
```
