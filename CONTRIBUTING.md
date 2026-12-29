# Contributing to Tego

Thanks for helping build Tego, the open-source portfolio tracker that knows what happens when your bank
fails. This document covers the legal requirements and the engineering practices every pull request follows.

These rules are defaults, not dogma. If a rule gets in the way and breaking it clearly pays off, propose the
change in an ADR (`docs/adr/`) or explain the exception in the PR description. Don't break a rule silently.

---

## 0. Before you contribute

### What we accept today

- **Yes: problem reports, ideas, and corrections to rules or data**, as
  [issues](https://github.com/lucas-oma/tegofolio/issues/new/choose). Data needs an official source we can check: a law,
  a regulator, or the institution itself.
- **Not yet: outside pull requests**, whether code, data, or docs. We can't merge them until a lawyer has reviewed our
  contributor agreement. If you'd like to write something, open an issue first so we can tell you when it's possible.
- **Security problems** are reported in private: see [`SECURITY.md`](SECURITY.md).
- Never include real financial data, passwords, or keys, not even in screenshots.
- Everyone follows the [code of conduct](CODE_OF_CONDUCT.md).

The rest of this document applies to all code, including the maintainer's.

### License and CLA

- The core repository is licensed under **AGPL-3.0** (`LICENSE`).
- Every outside pull request needs a signed **Contributor License Agreement** ([`CLA.md`](CLA.md)): code, data, and docs
  alike. You keep your copyright. We use a CLA and not a DCO because the project has to keep the right to relicense
  (cloud modules, commercial licenses).
- **How to sign, once pull requests open:** a bot comments on your first one with a link. You sign in with GitHub and
  accept, once. If the text changes, it asks again. A pull request can't be merged until everyone who wrote part of it
  has signed.
- New source files start with an SPDX header:
  ```ts
  // SPDX-License-Identifier: AGPL-3.0-only
  ```
- "Tego" and its logo are trademarks (`TRADEMARKS.md`). Forks must rebrand.

### Clean-room rule

Wealthfolio (our main product reference), Ghostfolio, and any other AGPL tracker: we take **product and UX
inspiration only** (features, flows, concepts). **Never copy their code, schemas, migrations, tests, or
assets**, and don't paste their source into an AI assistant as a reference to reproduce.

**No product or brand names in the codebase.** Code, code comments, commit messages, ADRs, docs other than
this one, and user-facing copy never mention other products, competitors, or brands. Describe the
behavior itself ("holdings-only tracking mode"), not where the idea came from. External services we
integrate with (e.g. a price provider) are named only inside their own provider module.

### Dependencies

Use only AGPL-compatible licenses: MIT, BSD, ISC, Apache-2.0, LGPL, MPL-2.0, (A)GPL. CI runs a license
scan. Before you add a dependency, check its license, how well it's maintained, and its size. Don't add a
dependency for something that takes about 20 lines of code to write yourself.

### Non-goals

We show data, exposure, and math. We never give **investment advice** or recommend specific instruments or
institutions. That includes the rebalancing helper, which says _how much_ to move but never _where_.
There's no custody, no trading, no moving money, and the MVP stores no bank credentials.

---

## 1. TypeScript

- `strict: true`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`.
- No `any`. Use `unknown` and narrow it. No non-null assertions (`!`) outside tests.
- No `as` casts except at validated boundaries (after Zod parsing).
- Prefer `type` aliases and discriminated unions over class hierarchies. Use string-literal unions or
  `as const` objects, never TS `enum`.
- Every `switch` on a union is exhaustive and has an `assertNever(x)` default.
- Use **branded types** for anything easy to mix up: `TenantId`, `InstitutionId`, `CurrencyCode`, `Money`,
  `Rate`, `IsoDate`. Code that expects an `AccountId` must not accept a `PositionId`.
- Named exports only. Default exports only where Next.js requires them (pages, layouts, routes).

## 2. Money, dates and numbers (domain-critical)

- **Never use floating point for money.** Use `decimal.js` in TS and `NUMERIC` in Postgres.
- **`Money` is a value object:** `{ amount: Decimal, currency: CurrencyCode }`, never a bare number. Do
  arithmetic only through `Money` helpers, which reject mixed currencies.
- Minor units come from an ISO 4217 table (PYG = 0, USD = 2, BHD = 3…).
- Round **only at explicit boundaries** (display, payouts, persisted cashflows), with a declared rounding
  mode (default: half-even / banker's). Never round intermediate results.
- Rates are `Decimal` fractions internally (`0.095`), never percentages (`9.5`). Convert only in the UI.
- **Financial dates are calendar dates** (`IsoDate`, `YYYY-MM-DD`), not timestamps. Use Temporal (polyfill)
  or a date-only library. Never use `new Date()` for financial dates. Timestamps (`created_at`) are UTC
  `timestamptz`.
- **Time is injected.** `packages/core` never calls `Date.now()` or `new Date()`. Pass `asOf: IsoDate`
  instead.
- **Randomness is injected too.** Simulations (Monte Carlo, what-if) take a seeded RNG as a parameter and
  never call `Math.random()`, so the same seed always produces the same percentile bands.
- Manual prices and FX overrides are stored like any other quote, with `source: 'manual'`. They never
  silently replace provider data; both stay traceable.
- Every FX conversion records `{ rate, source, date }` next to the converted amount.
- Every coverage number can be traced back to its scheme id, scheme version, parameter values, and source.
- Valuations can be reproduced for any date: `value(asset, date)` is deterministic given the ledger, rates,
  and scheme versions.
- XIRR uses a robust solver (Newton with a bisection fallback) and handles "no solution" explicitly.

## 3. Architecture and boundaries

- **Global core, local packs.** Nothing in `packages/core`, the data model, or the UI is specific to one
  country. All country-specific material (insurance rules, institutions, local product names, FX sources,
  holidays, legal texts, demo data) lives in a jurisdiction pack. Core code never contains identifiers
  like `PY`, `FGD`, or `CDA`.
- `packages/core` is **pure**: no I/O, no `fetch`, no DB, no env vars, no React, no Next.js, no logging
  side effects. Data goes in and results come out. ESLint `import/no-restricted-paths` enforces this
  (`core` can't import from `db`, `web`, or `providers`).
- `packages/jurisdictions/*` hold data and thin providers only. Any logic a pack needs belongs in core as a
  generic capability.
- **Functional core, imperative shell:** services in `apps/web/src/server/services/*` (or feature
  services) load data, call core, and persist the results.
- Validate **all external input with Zod** at the edge: route handlers, server actions, pack YAML, CSV
  imports, provider responses. Inside the system, trust the types.
- Services return a typed `Result<T, DomainError>` for expected failures. Throw only for bugs and states
  that should never happen. Map `DomainError` codes to HTTP responses and to i18n keys in one place.
- No business logic in React components, route handlers, or server actions. They call services.
- Providers are injected through interfaces: `MarketDataProvider`, `FxProvider`, `RateBoardProvider`,
  `InstitutionStatusProvider`, `ValuationProvider`, `ImportParser`, `Notifier`. Use plain function
  parameters or factory functions for dependency injection, not a DI framework.
- Keep files small and cohesive. In `apps/web`, organize by feature folder (`features/coverage/*`), not by
  technical layer.

## 4. Database (Drizzle + Postgres)

- Money columns are `numeric(28, 10)` for the amount plus `char(3)` for the currency. Never use `float`,
  `real`, or `double`.
- Every tenant-owned table has `tenant_id NOT NULL` and an index that starts with `tenant_id`. Every
  repository function takes `tenantId` as its **first argument**. There's no unscoped query helper.
- Use foreign keys, `NOT NULL`, `CHECK` constraints, and unique indexes. The DB is the last line of
  defense.
- **The ledger is append-only.** Never update an activity in place in a way that changes its financial
  meaning. Correct it with a reversal plus a new entry, or with an explicit `superseded_by`. Keep
  `created_at` and `created_by`.
- Soft-delete only where users expect "undo". Financial history is never hard-deleted, except when a user
  asks for their account to be deleted.
- Migrations are forward-only, committed, and reviewed, and must run both on an empty DB and on production
  data. **Never edit a merged migration.**
- Multi-step writes happen in a single transaction. Imports and cron jobs use idempotency keys.
- Avoid N+1 queries: batch loads per request, and add indexes in the same PR as the query that needs them.
- **Supabase is only a Postgres host.** Don't use Supabase Auth, Edge Functions, Storage, Realtime, or
  RLS-only business logic. The app knows only `DATABASE_URL`.

## 5. Next.js

- Server Components by default. Add `"use client"` only for interactivity, and keep client bundles small.
- Server actions validate input with Zod, check auth and tenant, call a service, and return a typed result.
  Never trust form data.
- Route handlers under `/api/v1/*` are the public, versioned API. Keep them stable and documented
  (OpenAPI generated from Zod), and never break them without a version bump.
- Cron routes (`/api/cron/*`) verify `CRON_SECRET`, are idempotent, process in bounded batches, and log a
  summary.
- Be explicit about caching. Financial data belongs to a tenant, so never put tenant data in a shared
  cache.
- Validate env vars with Zod at startup (`env.ts`). The app must fail fast when config is missing.

## 6. Security

- Authentication goes through Better Auth. **Every service call checks authorization** (tenant membership
  and role). Never rely on the UI hiding something.
- No secrets in code, logs, or client bundles. Only `NEXT_PUBLIC_*` variables reach the browser.
- Rate-limit auth, imports, and public endpoints, including the public coverage calculator.
- Validate file uploads (CSV/PDF): enforce size limits, check the type, and parse safely.
- Set security headers (CSP, HSTS, frame-ancestors), use CSRF protection for mutations and secure cookies.
- Write an audit log entry for every mutation of financial data and every auth event.
- Run `pnpm audit` and Renovate/Dependabot in CI. Pin dependency versions and commit the lockfile.
- Minimize PII: don't store what we don't need. No national ID numbers, no bank credentials.

## 7. Testing

- **Write tests first for all financial logic.** Every formula has reference cases with known answers:
  spreadsheet XIRR, published day-count examples, and legal examples from jurisdiction packs.
- **Test pyramid:** many unit tests in `core`, fewer integration tests (services against a real Postgres),
  and a thin layer of Playwright E2E tests for critical flows.
- **Property-based tests** (fast-check) cover invariants, for example:
  - covered + uncovered = eligible total (no money is created or lost);
  - coverage never exceeds the cap, except for declared 100% exceptions or overrides;
  - splitting a joint account and summing the shares gives back the original balance;
  - converting A→B→A returns the original amount within rounding tolerance.
- **Golden tests per jurisdiction pack** live with the pack and run in CI.
- Use snapshot tests only for stable serialized outputs (such as generated schedules), never for UI
  markup.
- Tests are deterministic: fixed `asOf` dates, seeded data, no network access, faked providers.
- Coverage target: `packages/core` ≥ 90% of lines and branches. Overall coverage isn't a goal in itself.
- **Never weaken a test to make it pass.** If a test is wrong, explain why in the PR.

## 8. Error handling and observability

- Write structured JSON logs (pino) with `requestId` and `tenantId`. Keep PII and plain amounts out of
  logs.
- Use error tracking (Sentry or similar; self-hosting it is optional). Errors carry codes, not just
  messages.
- User-facing errors are i18n keys, never raw exception text.
- `/api/health` checks DB connectivity. Docker and uptime checks use it.
- Cron jobs log their start and end, items processed, failures, and duration.

## 9. Localization

- **Code is 100% English.** Spanish (or any other language) never appears in identifiers. Local product
  names (CDA, caja de ahorro…) exist only as pack data and translations.
- No user-facing string literals in code, and a lint rule enforces it. That covers every UI string, email,
  alert, error, validation message, CSV/PDF header, and demo label, which all go through `next-intl`
  catalogs.
- English (`en`) is the default locale, and Spanish (`es`) is complete too (ADR-0044). Adding a language should
  take only a new catalog file plus pack translations, with no code changes.
- Message keys are English and namespaced by feature: `positions.form.maturityDate.label`.
- Use ICU MessageFormat for plurals and selects. Never concatenate translated fragments.
- Format numbers, money, dates, and percentages with `Intl` in the user's locale, respecting ISO 4217
  minor units.
- Store domain enums in English and translate them at render time.
- **Locale ≠ jurisdiction.** The UI language is independent of the countries where assets are held.
- CI fails on keys missing from the default locale and on hard-coded JSX strings.

## 10. Code style and tooling

- ESLint (typescript-eslint strict, import rules, boundaries) and Prettier. CI allows zero warnings.
- Comments explain **why**, not what. For any non-obvious rule, link the source: law article, ADR, or
  spec.
- No dead code and no commented-out code. Every TODO links to an issue, except `TODO_verify` for
  regulatory items (see §15).
- Keep functions small and pure where you can. Avoid boolean parameters; use an options object or split
  the function in two.

## 11. Git and PR workflow

- Trunk-based development: short-lived branches and small PRs (ideally under 400 changed lines), merged
  with squash.
- Branch names follow `<type>/<short-kebab>`: `feat/coverage-engine`, `fix/xirr-no-solution`.
- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat(coverage): ...`,
  `fix(core): ...`. Use Changesets (or similar) for versioning.
- Every PR has a description of what and why, a linked issue, added or updated tests, screenshots for UI
  changes, and migration notes if any.
- CI must pass: typecheck, lint, unit, integration, golden pack tests, i18n key check, license check, and
  build (web and Docker image).
- **An ADR is required** for significant new dependencies, schema changes to core models, changes to the
  scheme rule schema, and anything that deviates from the project brief.

## 12. Performance

- Compute heavy aggregates (exposure, valuations) on write or in cron and store snapshots. Render from the
  snapshots, and recompute on demand when inputs change.
- Every list endpoint has pagination and limits.
- Measure before you optimize. Keep a benchmark for XIRR and schedule generation on large portfolios.

## 13. Self-host parity

- Every feature works in the self-hosted Docker setup unless it's explicitly a cloud-only module.
- Core and services never import vendor SDKs (Vercel, Supabase). Platform-specific code sits behind an
  interface that has a self-host implementation.
- CI builds and smoke-tests the Docker image on every merge to `main`.

### Privacy-first defaults

- Self-host ships with **no third-party analytics or telemetry**. Error tracking (Sentry or similar) is
  opt-in through config.
- Tego works fully offline from external services, except for optional price and FX providers.
- All user data can be exported.

### Extensibility

- Design provider and importer interfaces so a future add-on/plugin system can implement them without
  refactors. Keep them typed, small, and stable, with no framework types in their signatures.

## 14. Documentation

- The README covers what Tego is, a self-host quickstart (5 minutes), dev setup, and an architecture
  diagram.
- Decisions go in `docs/adr/`. See also `docs/adding-a-jurisdiction.md` and `docs/verification.md`
  (generated).
- The public API is documented with OpenAPI. Keep its examples up to date.
- Every exported function in `packages/core` has TSDoc, including units: fraction vs percent, currency,
  and date semantics.

## 15. Jurisdiction packs and regulatory data

### Adding a jurisdiction pack

A pack lives in `packages/jurisdictions/<cc>/`, where `<cc>` is a lowercase ISO 3166-1 alpha-2 code:

```
packages/jurisdictions/<cc>/
├─ pack.yaml                 # metadata: country, currency, default locale, maintainers, status
├─ schemes/<scheme-id>.yaml  # deposit-insurance scheme(s), versioned
├─ parameters/<series>.yaml  # effective-dated series used by formulas (e.g. minimum wage)
├─ institutions.yaml         # seed list: name, type, regulator, scheme membership, group
├─ instrument-aliases.yaml   # local product names → core instrument types (+ default terms)
├─ calendars/holidays.yaml   # business-day calendar
├─ price-index.json         # official consumer prices, to compare with inflation (optional)
├─ tax.yaml                  # withholding rules (optional)
├─ contribution-limits.yaml  # annual limits for tax-advantaged accounts (optional, e.g. US IRA/401k)
├─ providers.ts              # free providers: official FX, etc.
├─ i18n/                     # local wording for product names and scheme concepts, per locale
├─ legal/                    # source texts (laws, regulator FAQs) referenced by the YAML
├─ demo/                     # demo dataset, including a realistic failure scenario
└─ tests/                    # golden test cases for this jurisdiction's rules
```

1. Copy an existing pack (`py` or `us`) as a template.
2. Fill in the data. Every rule value carries a `source:` (a URL, or a `legal/` file plus article).
   Each scheme version is **complete**: it restates every rule and inherits nothing from earlier
   versions, so you can audit any version on its own. All values (institution types, instrument types,
   rule keys) are English core values. Local names go only in aliases and `i18n/`.
3. Write golden tests from the law's own examples and from realistic depositor scenarios.
4. Run the pack validation and tests. CI fails on schema errors.
5. **Adding a country must not require core code changes.** If the scheme schema can't express a rule,
   write an ADR that extends the generic schema first, then write the pack.

The full guide is in `docs/adding-a-jurisdiction.md`.

### Regulatory values: never guess

- Never invent a cap, a date, a percentage, or a rule. If a value isn't confirmed, mark it `TODO_verify`
  and give the source you need.
- `docs/verification.md` is generated from all `TODO_verify` markers. Keep it current.

---

## 16. Naming conventions (enforced)

### 16.1 General

- **English only**, US spelling (`color`, `normalize`, `canceled`).
- Use the **domain glossary (§16.10)**. One concept gets one word everywhere: DB, code, API, i18n keys.
- No abbreviations except: `id`, `url`, `api`, `fx`, `db`, `iso`, `xirr`, `twr`, `cron`, `env`, `i18n`,
  `pdf`, `csv`. Write `amount`, not `amt`; `institution`, not `inst`; `transaction`, not `tx`.
- Treat acronyms as words in camel/Pascal case: `fxRate`, `apiKey`, `IsoDate`, `XirrResult`,
  `parseCsvRow`.
- No Hungarian notation or type prefixes (`strName`, `IUser`, `TProps`, `EStatus`).

### 16.2 Casing by artifact

| Artifact                                     | Convention                           | Example                                |
| -------------------------------------------- | ------------------------------------ | -------------------------------------- |
| Variables, functions, methods, object keys   | `camelCase`                          | `accruedInterest`, `calculateCoverage` |
| Types, interfaces, classes, React components | `PascalCase`                         | `TimeDeposit`, `CoverageSummary`       |
| True compile-time constants                  | `SCREAMING_SNAKE_CASE`               | `MAX_IMPORT_ROWS`                      |
| String-literal union / enum-like values      | `snake_case`                         | `'time_deposit'`, `'in_liquidation'`   |
| File and folder names                        | `kebab-case`                         | `coverage-summary.tsx`, `day-count.ts` |
| DB tables (plural) and columns               | `snake_case`                         | `insurance_payouts`, `tenant_id`       |
| DB indexes / constraints                     | `<table>_<cols>_<kind>`              | `positions_tenant_id_idx`              |
| REST paths                                   | `kebab-case`, plural nouns           | `/api/v1/insurance-schemes/{schemeId}` |
| JSON API fields and query params             | `camelCase`                          | `{ "maturityDate": "2027-01-15" }`     |
| Env vars                                     | `SCREAMING_SNAKE_CASE`               | `DATABASE_URL`, `CRON_SECRET`          |
| i18n message keys                            | `camelCase` segments, dot-namespaced | `coverage.summary.uncoveredAmount`     |
| YAML keys in jurisdiction packs              | `snake_case`                         | `covered_base`, `payout_deadline_days` |
| Jurisdiction codes                           | lowercase ISO 3166-1 alpha-2         | `py`, `us`, `br`                       |
| Scheme ids                                   | `UPPERCASE-COUNTRY-ACRONYM`          | `PY-FGD`, `US-FDIC`, `BR-FGC`          |
| Currency codes                               | uppercase ISO 4217                   | `PYG`, `USD`                           |
| Packages                                     | `@tego/<kebab-name>`                 | `@tego/core`, `@tego/jurisdictions`    |
| Git branches                                 | `<type>/<short-kebab>`               | `feat/coverage-engine`                 |

Drizzle maps `snake_case` columns to `camelCase` TS fields. Never let `snake_case` leak into TS code or the
API.

### 16.3 Functions

Start every function name with a verb that states its intent:

| Prefix                                        | Meaning                                     | Example                                     |
| --------------------------------------------- | ------------------------------------------- | ------------------------------------------- |
| `calculate*`                                  | pure math returning a value                 | `calculateAccruedInterest`, `calculateXirr` |
| `generate*`                                   | produces collections or schedules           | `generateCashflowSchedule`                  |
| `evaluate*`                                   | applies rules to inputs                     | `evaluateSchemeCoverage`                    |
| `get*`                                        | cheap, synchronous, no I/O                  | `getCapAt`                                  |
| `find*` / `list*`                             | repository reads (async; nullable / arrays) | `findPositionById`                          |
| `create*` / `update*` / `delete*` / `record*` | writes                                      | `recordInsurancePayout`                     |
| `parse*` / `format*` / `to*` / `from*`        | conversion                                  | `parseCsvRow`, `formatMoney`                |
| `is*` / `has*` / `can*` / `should*`           | booleans                                    | `isCovered`, `hasMatured`                   |
| `assert*`                                     | throws on violation                         | `assertSameCurrency`                        |

- Async functions don't get an `Async` suffix; the return type says it.
- When a function needs more than 2–3 parameters, take one options object:
  `calculateCoverage({ deposits, scheme, asOf })`.
- No boolean flag parameters.

### 16.4 Variables

- Booleans use an `is`/`has`/`can`/`should` prefix (`isFrozen`, `hasDebtNetting`).
- Collections are plural nouns (`positions`). Maps are named `<value>By<Key>` (`positionsById`,
  `capByDate`).
- Put units in the name when the type doesn't carry them: `rateFraction`, `termDays`, `timeoutMs`. Prefer
  types (`Money`, `Rate`, `IsoDate`) so suffixes aren't needed.
- Dates: `*Date` for an `IsoDate` (`maturityDate`, `asOf`), `*At` for a timestamp (`createdAt`,
  `frozenAt`).
- IDs: `<entity>Id`. Never use a bare `id` outside the entity's own object.
- Counts: `<noun>Count` (`positionCount`).
- Avoid generic names: `data`, `info`, `item`, `obj`, `temp`, `result` (unless it's returned immediately),
  `handle`, `manager`, `util`, `helper`.

### 16.5 Types

- Domain types are nouns: `Position`, `InsuranceScheme`, `ResolutionEvent`.
- Inputs and outputs: `<Action><Entity>Input` / `<Action><Entity>Output`. Results: `<Name>Result`.
- Zod schemas are named `<typeName>Schema` in camelCase (`createPositionInputSchema`), with types inferred
  through `z.infer`. One schema per type, colocated with the code that uses it.
- Branded ids are `<Entity>Id`. Value objects: `Money`, `Rate`, `IsoDate`, `CurrencyCode`.
- Error codes are `snake_case` (`'currency_mismatch'`) and map to the i18n keys `errors.<code>`.
- React props: `<ComponentName>Props`.

### 16.6 React / Next.js

- Components have `PascalCase` names in `kebab-case` files (`coverage-summary.tsx` exports
  `CoverageSummary`).
- Hooks: `use<Thing>`. Server actions: `<verb><Entity>Action`, in an `actions.ts` per feature.
- Services: `<entity>-service.ts`. Repositories: `<entity>-repository.ts`.
- Event handlers are named `handle<Event>`; callback props are named `on<Event>`.

### 16.7 Files and folders

- One main export per file, with the file named after it in kebab-case.
- Feature folders live in `apps/web/src/features/<feature>/` and contain `components/`, `actions.ts`,
  `<feature>-service.ts`, `<feature>-repository.ts`, `schemas.ts`, and `<feature>.test.ts`.
- Tests sit next to the code: `<name>.test.ts`. Integration tests are `<name>.int.test.ts`. E2E tests go in
  `apps/web/e2e/<flow>.spec.ts`.
- `index.ts` barrels exist only at package boundaries.

### 16.8 Database

- Tables are plural `snake_case`. The primary key is `id` (UUIDv7 or ULID). Foreign keys are named
  `<singular_table>_id`.
- Timestamps: `created_at`, `updated_at`, `deleted_at` (`timestamptz`). Business dates are
  `<name>_date` (`date`).
- Money uses `<name>_amount` + `<name>_currency`, or a single `currency` column when every amount in the
  table shares one currency.
- Booleans are `is_*` / `has_*`. Enums are stored as `text` + `CHECK` with snake_case values.
- Join tables are named `<table_a>_<table_b>`, in alphabetical order.

### 16.9 API

- Resources are plural nouns. Actions that aren't CRUD are sub-resources:
  `POST /api/v1/positions/{positionId}/rollover`.
- Error body: `{ "error": { "code": "currency_mismatch", "message": "...", "details": {} } }`.
- Pagination uses `?cursor=&limit=` and responds with `{ "data": [...], "nextCursor": "..." }`.
- Dates are `YYYY-MM-DD`, timestamps are ISO 8601 UTC, and money is
  `{ "amount": "1234.50", "currency": "USD" }` (the amount is a string to keep its precision).

### 16.10 Domain glossary (canonical English terms)

| Concept                                             | Canonical term in code                | Not                                       |
| --------------------------------------------------- | ------------------------------------- | ----------------------------------------- |
| Bank / financiera / cooperative / broker            | `institution`                         | bank, entity, provider                    |
| Deposit-insurance fund rules                        | `insuranceScheme` / `scheme`          | guarantee, fund, fgd                      |
| Term deposit (CDA, CDT, CDB, CD…)                   | `timeDeposit` / `'time_deposit'`      | cda, fixedDeposit, plazoFijo              |
| A holding of an instrument in an account            | `position`                            | holding, investment                       |
| Product definition (terms)                          | `instrument`                          | product, asset (asset = broader category) |
| A house, a car… kept at no institution              | `physicalAsset`                       | property, good, belonging                 |
| Ledger entry                                        | `activity`                            | transaction, movement, operation          |
| Expected coupon/principal payment                   | `expectedCashflow`                    | payment, schedule item                    |
| Amount protected by the scheme                      | `covered` / `coveredAmount`           | insured, guaranteed                       |
| Amount not protected                                | `uncovered` / `uncoveredAmount`       | uninsured, exposed                        |
| Coverage maximum                                    | `cap`                                 | limit, ceiling, tope                      |
| Offset of debts against deposits                    | `netting` (`debtNetting`)             | compensation, offset                      |
| Failure handling process                            | `resolution` / `resolutionEvent`      | bankruptcy, intervention (status only)    |
| Confirmed split of the money after a failure        | `settlement`                          | liquidation (status only), payout         |
| Insurance payment to a depositor                    | `insurancePayout`                     | refund, reimbursement                     |
| A step in which a failure's payouts are made        | `payoutStage`                         | instalment, tranche                       |
| Uncovered amount owed by the failed institution     | `claim` / `claimAsset`                | debt, receivable                          |
| Country rule bundle                                 | `jurisdiction` / `jurisdictionPack`   | country, locale (locale = language)       |
| Household / workspace                               | `tenant` (DB) / "household" (UI copy) | org, family, workspace                    |
| Point-in-time of a calculation                      | `asOf`                                | date, now, today                          |
| A person whose assets are tracked (may not sign in) | `householdMember`                     | user (user = login), person               |
| An owner of an account and their share              | `accountOwner`                        | holder, titular                           |
| A co-owner outside the household, known by name     | `externalName` / `'external'`         | guest, thirdParty                         |
| Money owed to an institution                        | `debt` / `'liability'`                | loan, credit                              |
| What a deposit is for, when it affects coverage     | `depositPurpose`                      | reason, use                               |
| Protection a household defines itself               | `ownCoverage` / `householdScheme`     | custom scheme, private insurance          |
| Account category a scheme sets its cap by           | `ownershipCategory`                   | account type, title                       |
| A person a scheme doesn't cover at an institution   | `depositorExclusion`                  | insider, blacklist                        |
| Balance recorded on a date without history          | `holdingsSnapshot`                    | balance entry, statement                  |
| Renewal of a term deposit into a new one            | `rollover`                            | renewal, renovación                       |
| Interest earned but not yet paid                    | `accruedInterest`                     | devengado, accumulated                    |
| A scheduled interest payment                        | `coupon`                              | cupón, interest payment                   |
| The period one coupon covers                        | `accrualStart` / `accrualEnd`         | interest period                           |
| How days become a year fraction                     | `dayCount`                            | base de cálculo, basis                    |
| A day banks are open                                | `businessDay`                         | working day, día hábil                    |
| Cancelling before maturity                          | `earlyRedemption`                     | cancelación anticipada, withdrawal        |
| What a cap applies to (person at an institution…)   | `coverageUnit`                        | bucket, group                             |
| Deposits used to pay off a debt when netting        | `netted`                              | compensated, deducted                     |
| Working out what a failure would mean, storing none | `simulateFailure` / "what if" (UI)    | stress test, scenario                     |
| Deposit bought from another holder                  | `secondaryMarketAcquisition`          | traded, resold                            |
| Coverage that can't be worked out yet               | `undetermined`                        | unknown, pending                          |
| Part of net worth that depends on an institution    | `exposure`                            | risk, allocation                          |
| How what's owned is divided (type, country…)        | `breakdown`                           | allocation, distribution                  |
| What a product earned in a period                   | `gain`                                | profit, contribution                      |
| Net worth in the years ahead, as assumed            | `projection`                          | forecast, prediction                      |
| What a person supposes about the future             | `assumption`                          | parameter, scenario                       |
| Something a household saves for                     | `goal`                                | target, objective                         |
| Part of the money taken out each year               | `withdrawalRate`                      | safe rate, drawdown                       |
| How much a yearly return varies                     | `annualVolatility`                    | risk                                      |
| Money put in an account with a yearly limit         | `contribution`                        | deposit, payment                          |
| Kind of account with a yearly limit                 | `planType`                            | account type                              |
| How much a price moves in a year                    | `volatility`                          | risk score                                |
| Official consumer prices, to measure inflation      | `priceIndex`                          | cpi, ipc                                  |
| What the rows of an imported file are               | `importKind`                          | file type, format                         |
| How a bank's CSV is read, saved to use again        | `importTemplate` / `mapping`          | profile, preset                           |
| Lets another program use a household's data         | `apiKey`                              | token, secret                             |
| A file with everything a household has              | `householdCopy` / "full copy" (UI)    | backup, dump, export (the CSV files)      |
| Interest and dividends received or expected         | `income`                              | earnings, yield                           |
| Something the household is told about               | `alert`                               | notification (its delivery), warning      |
| Who owes a deposit or bond, if not its keeper       | `issuer`                              | emitter, custodian (who keeps it)         |
| A check that opens alerts                           | `alertRule`                           | trigger, monitor                          |
| Share of net worth above which a rule alerts        | `threshold`                           | limit, cap (insurance only)               |
| Shares, fund units or coins held                    | `units` / `quantity`                  | amount (money), size                      |
| Units held when entries start                       | `opening`                             | initial lot, seed                         |
| A price jump that may be a split nobody recorded    | `possibleSplit`                       | split alert, corporate action             |
| Paid on average for each unit held, fees included   | `averageCost`                         | cost basis per share, PMC                 |
| Gain on units still held / already sold             | `unrealizedGain` / `realizedGain`     | paper profit, P&L                         |

Add new terms to this table in the same PR that introduces them.
