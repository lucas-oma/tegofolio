# ADR-0006: Jurisdiction pack model

- **Status:** accepted
- **Date:** 2026-11-16

## Context

Everything country-specific (deposit-insurance rules, institutions, local product names, holidays, FX
sources, legal texts) must live outside the engine, so a new country can be added without core code
changes. These values are regulatory facts, so each one needs a traceable source.

## Decision

- A pack is a folder `packages/jurisdictions/<cc>/` (lowercase ISO 3166-1 alpha-2) of **data files**:
  `pack.yaml`, `schemes/<SCHEME-ID>.yaml`, `parameters/<series_id>.yaml`, `institutions.yaml`,
  `instrument-aliases.yaml`, `calendars/<calendar_id>.yaml`, optionally `contribution-limits.yaml`, plus
  `i18n/<language>.json` and `legal/`. File names must match the ids inside them.
- **YAML is `snake_case`** (CONTRIBUTING §16.2). The loader converts keys to `camelCase`, leaving values
  unchanged, before validation, so `snake_case` never reaches TypeScript.
- **YAML rules:** YAML 1.2 (dates stay strings, `no` isn't a boolean), duplicate keys rejected, aliases
  rejected, and decimals written as quoted strings (never YAML floats).
- **Validation happens in three layers:**
  1. Zod schemas (`@tego/jurisdictions-schema`), each checked at compile time to produce the core types
     (`satisfies z.ZodType<InsuranceScheme>`);
  2. cross-file checks in the loader: referenced series exist, share the cap's currency, and have a value
     in force; member overrides name known institutions; ids are unique; the default language has labels
     for every alias and scheme;
  3. cross-pack checks in the registry (parameter series ids are unique globally).
- **Sources and verification:** every rule value has a source (a `legal/` document and/or a URL, with the
  article). An unconfirmed value carries `todo_verify`, and so may a source that isn't known yet.
  `docs/verification.md` is generated from every marker and every referenced-but-missing document.
  CI fails if it's stale or if any pack is invalid.
- **Vocabularies are core and English** (instrument types, institution types, scheme enums). Local names
  (e.g. a country's name for a term deposit) exist only as alias ids and translated labels.
- **Runtime access:** for now the loader reads YAML from disk (CLI, tests, and the DB seed in the next
  step). When the web app needs packs at runtime, they'll be compiled to validated JSON at build time,
  so serverless and standalone builds don't depend on the filesystem layout.

## Consequences

- Adding a country is data plus golden tests. If the schema can't express a rule, the schema is
  extended first, with an ADR (see ADR-0007).
- Contributors get every error in one run, with file and field paths.
- Missing legal texts are visible as verification items, not hidden.

## Alternatives considered

- **Packs as TypeScript modules.** They'd be type-safe without a loader, but they invite logic into packs
  and are harder for non-developers to review.
- **JSON instead of YAML.** It has no comments, and long legal rule sets are harder to read.
