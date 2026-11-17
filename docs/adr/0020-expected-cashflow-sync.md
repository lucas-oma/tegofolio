# ADR-0020: Syncing and reconciling expected cashflows

- **Status:** accepted
- **Date:** 2026-11-17

## Context

ADR-0016 stores the payments an instrument's terms say are due (`expected_cashflows`, with a
`terms_hash`). They must follow changes to the terms and to the holiday calendar (ADR-0018). They must also
be checked against what actually arrived, without rewriting history.

## Decision

- **One sync function per position, used by screens and by the daily `reconcile` job:**
  1. parse the stored terms (ADR-0019) and load the calendar;
  2. generate the schedule and round each payment to the currency's minor units (half-even);
  3. diff against the stored rows by kind and unadjusted date: insert, update or cancel;
  4. classify each open row from the activities linked to it.
- **Change detection:** `terms_hash` = SHA-256 of the stored terms, the currency and the calendar's
  fingerprint (SHA-256 of its weekend days and active holiday dates). A new decree therefore changes the
  hash, and the next sync moves the affected payments.
- **History is kept:**
  - `paid` and `partial` rows are never changed or cancelled by a sync.
  - Payments that are no longer due become `cancelled`, not deleted.
  - Rows due again are revived.
- **Received amount** = linked `interest`, `redemption` and `tax_withholding` activities, excluding
  reversals and the entries they reverse.
- **Status:**
  - `paid` within one minor unit of the expected amount (bank rounding);
  - `partial` below that;
  - `expected` until the due date;
  - then `late`;
  - `missed` after 30 days (a default, to be configurable).
- **Daily job:** it processes positions with `positions.cashflows_reconciled_on` before `asOf`, in batches,
  each with its own `tenant_id`.
  - The column makes runs resumable and idempotent per date.
  - Positions with invalid terms or a missing calendar are counted as failed and still marked done, so one
    bad record never blocks the rest.
  - The job's query is the only cross-household read, and it returns ids only.

## Consequences

- A holiday decree reaches every affected deposit by the next daily run, or immediately when a screen
  syncs the position.
- Expected amounts are rounded per payment, as banks pay them. Engine accruals stay exact.
- Late and missed thresholds may vary by country or institution later. They're parameters, not
  hard-coded per pack.

## Alternatives considered

- **Deleting and regenerating all rows on every change.** It loses links from activities and the history
  of settled payments.
- **Triggering recalculation from the holiday seed.** It couples seeding to tenants' data. The hash plus
  the daily job reach the same result with less machinery.
