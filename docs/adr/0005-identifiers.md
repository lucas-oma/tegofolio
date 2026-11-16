# ADR-0005: Identifiers (UUIDv7, branded per entity)

- **Status:** accepted
- **Date:** 2026-11-15

## Context

Primary keys must be safe to generate anywhere (imports, offline, multiple processes), friendly to
B-tree indexes, and impossible to mix up between entities in TypeScript.

## Decision

- Every primary key is a **UUIDv7** stored in a Postgres `uuid` column. UUIDv7 ids are time-ordered, so
  inserts stay index-local.
- Ids are **generated in the application** (`packages/db`), not by the database, so the code doesn't
  depend on the Postgres version or the hosting provider. Core never generates ids, because that would
  need time and randomness.
- In TypeScript, every entity has its own **branded id type** (`AccountId`, `PositionId`, …), created
  only through `parseEntityId(kind, value)`, which validates lowercase canonical UUID form.

## Consequences

- Passing a `PositionId` where an `AccountId` is expected is a compile error.
- A UUIDv7 reveals its creation time (to the millisecond). That's acceptable: ids aren't secrets, and
  every row already has `created_at`.

## Alternatives considered

- **ULID.** It has the same ordering benefits but isn't a native Postgres type, and UUIDv7 is now the
  standard.
- **Serial integers.** They leak row counts and need the database to generate them.
