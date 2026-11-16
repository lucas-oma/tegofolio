# ADR-0012: Provider plug-in points

- **Status:** accepted
- **Date:** 2026-11-16

## Context

Exchange rates, prices, rate boards, institution status, valuations, statement parsing and notifications
come from outside the system. Free sources ship with jurisdiction packs, the cloud edition adds
proprietary feeds, and a future add-on system may let others contribute. The core must not depend on
any of them.

## Decision

- `@tego/providers` defines one small interface per kind: `FxProvider`, `MarketDataProvider`,
  `RateBoardProvider`, `InstitutionStatusProvider`, `ValuationProvider`, `ImportParser`, `Notifier`.
- **The interfaces use only core types** (`Money`, `IsoDate`, `CurrencyCode`, `Rate`, `Result`). They never
  expose a web framework, SDK or HTTP type, so add-ons and cloud modules can implement them unchanged.
- **Every provider has a stable `snake_case` id**, recorded as the `source` of every value it returns, so
  each number can be traced (an FX rate's source and date, a price's source).
- **Expected failures are returned, not thrown:** `Result<T, ProviderError>` with a code (`unavailable`,
  `rate_limited`…) and no secrets or personal data.
- **A registry** (`createProviderRegistry`) collects the providers registered by enabled packs and by the
  deployment, rejects duplicate ids, and lets services look them up by kind. Implementations arrive with
  their features (e.g. the Paraguayan central bank FX provider in Phase 1).
- Import parsers receive bytes, never paths or URLs, so a parser can't read files or fetch on its own.

## Consequences

- Adding a data source means implementing one interface and registering it. Core and services don't
  change.
- Third-party add-ons running in the app process remain AGPL-bound (see backlog). Isolating untrusted
  add-ons is out of scope until a plugin system is designed.

## Alternatives considered

- **Calling external APIs directly from services.** Self-hosted, cloud and test setups couldn't swap
  sources, and the source of each value wouldn't be recorded consistently.
