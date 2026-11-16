# ADR-0004: Calendar dates, injected time and injected randomness

- **Status:** accepted
- **Date:** 2026-11-15

## Context

Financial dates (issue, maturity, payout, failure date) are calendar days. They aren't instants. A JS
`Date` is a timestamp, so time zones shift such dates by a day. On top of that, calculations must be
reproducible: `value(asset, date)` has to return the same answer every time.

## Decision

- **`IsoDate`** is a branded `YYYY-MM-DD` string. It's serializable as-is, maps to Postgres `date`, and
  string order equals chronological order. Arithmetic uses Temporal `PlainDate` through
  `temporal-polyfill`, wrapped in `iso-date.ts`. That's the only module allowed to import it, which makes
  moving to native `Temporal` a one-file change.
- Month and year arithmetic clamps to the end of the month (Jan 31 + 1 month = Feb 28/29). Day-count
  conventions build on these primitives in Phase 1.
- **Time is injected:** `packages/core` never reads the clock (`Date.now()` and `new Date()` are
  forbidden by lint). Callers pass `asOf: IsoDate`.
- **Randomness is injected:** simulations receive a `RandomSource`, and `Math.random()` is forbidden in
  core. `createSeededRandom(seed)` uses xoshiro128** seeded by splitmix32. It's deterministic and fast,
  and it isn't meant for cryptography.
- Timestamps (`created_at`) stay `timestamptz` in UTC, outside core.

## Consequences

- The same inputs always give the same outputs, including Monte Carlo bands (fixed seed).
- Callers must thread `asOf` and a `RandomSource` through explicitly.

## Alternatives considered

- **Native `Temporal` only.** It isn't yet available in every runtime we target. The wrapper lets us
  switch later.
- **A `Date`-based date library.** These are still timestamps underneath.
