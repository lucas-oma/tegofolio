# ADR-0009: Valuation model and account tracking modes

- **Status:** accepted (tables are built in Phase 1)
- **Date:** 2026-11-16

## Context

Net worth, performance, and coverage all depend on "what is this position worth on date D?". The answer
must be reproducible. Users also differ: some log every transaction, others only want to type "balance X
at institution Y" and see their coverage.

## Decision

- **Valuation is a pure function:** `value(position, asOf)` is computed in `packages/core` from the ledger,
  price quotes, FX rates, and scheme versions. Given the same inputs, it always returns the same result.
- **Each instrument has a valuation mode:**
  - `accrual`: principal plus accrued interest from the instrument's terms. This is the default for
    deposits and bonds held to maturity.
  - `manual_price`: a user-entered price, stored as a quote with `source: manual`.
  - `market_price`: a quote from a market-data provider.
- **Each account has a tracking mode:**
  - `transactions`: a full activity ledger, which gives full performance analytics (XIRR, TWR).
  - `holdings`: periodic **holdings snapshots** (date, instrument, quantity or balance) with no
    transaction history. Coverage works fully, since it only needs balances. Performance is approximated
    from the changes between snapshots and is flagged as approximate in the UI.

  An account can switch from `holdings` to `transactions`; its snapshots then become the opening
  balances.

- **The ledger is the source of truth.** Valuation, accrual, and exposure snapshots are derived data,
  computed on write or in cron, stored for fast reads, and always recomputable.
- **Every converted amount** stores the FX rate id (rate, source, date) it used. **Every coverage result**
  stores the scheme version id and its rules hash.

## Consequences

- Holdings mode lets launch users get coverage answers with almost no data entry, and it can still
  upgrade to full tracking.
- Two data paths (activities vs snapshots) feed the same valuation function, which needs careful tests.
- `tracking_mode` and the holdings-snapshot table join the core data model in Phase 1.
- Build order (decided 2026-11-16): the `holdings` (balances-only) screens come first in Phase 1, before
  the full-history screens, because they're the fastest path to a coverage answer at launch.

## Alternatives considered

- **Transactions only.** It's simpler, but it blocks the most common launch use case: checking coverage
  without logging history.
- **Storing values as the source of truth.** It's fast but not reproducible, and corrections become
  impossible to audit.
