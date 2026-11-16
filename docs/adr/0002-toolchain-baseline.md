# ADR-0002: Toolchain baseline

- **Status:** accepted
- **Date:** 2026-11-15

## Context

We want the newest stable tooling, but only versions the rest of the toolchain supports. Mismatched
majors (for example, a TypeScript version the linter can't parse) lead to silent gaps in checking.

## Decision

- **Node:** Active LTS 26 (`.nvmrc`). `engines` allows ≥ 22.13 so older LTS machines still work.
- **pnpm 11** via corepack, pinned in `packageManager`. pnpm 12 ships as a native binary that current
  corepack releases can't launch yet.
- **Turborepo 2** for task orchestration and caching.
- **TypeScript 6.0**, the newest version typescript-eslint supports (`<6.1`). We'll move to TypeScript 7
  once typed linting supports it.
- **ESLint 9** (flat config) with typescript-eslint `strictTypeChecked`, `import-x`, and
  `eslint-plugin-react`. We'll move to ESLint 10 once the React plugin supports it, because we rely on
  `react/jsx-no-literals` for the no-hard-coded-strings rule.
- **Prettier 3**, **Vitest 5**, **fast-check 4**.
- Internal packages export TypeScript source directly (`"exports": { ".": "./src/index.ts" }`), with no
  per-package build step. The web app and Vitest compile them on the fly.
- Exact versions are pinned (`save-exact`), and Renovate proposes upgrades after a 7-day cooling period.

## Consequences

- One typecheck/lint pass covers the whole repo with full type information.
- Three upgrades to track: TypeScript 7, ESLint 10, and pnpm 12 (backlog).
- Purity rules for `packages/core` are enforced by lint: no internal or I/O imports, no enums, no
  `Date.now()`/`new Date()`, no `Math.random()`, no `fetch`/`process`/`console`.

## Alternatives considered

- **TypeScript 7 without typed linting.** We'd lose the strict type-aware rules that the engineering
  practices rely on.
- **A per-package build step (bundling or `tsc` emit).** It adds a build graph and watch complexity, with no benefit
  while every consumer is in this repo.
