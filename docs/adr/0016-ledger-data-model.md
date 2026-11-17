# ADR-0016: Ledger data model (accounts, instruments, positions, activities)

- **Status:** accepted
- **Date:** 2026-11-16

## Context

Phase 1 tracks what households own: bank accounts and deposits first (the balances-only mode decided in
ADR-0009), then full transaction history, fixed-income schedules, FX and returns. Phase 2 evaluates
deposit-insurance coverage from the same data. The model has to support both tracking modes, every
instrument type (ADR-0007's core types), joint ownership (coverage splits by person), traceable FX, an
append-only ledger, and household isolation (ADR-0008).

## Decision

### Tables

**Who owns things**

| Table               | Purpose                                                 | Key columns                                                                                      |
| ------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `household_members` | People whose assets are tracked; may or may not sign in | `tenant_id`, `display_name`, `user_id?` (linked login). One is created for the owner at sign-up. |

**Where money is held**

| Table                       | Purpose                                                           | Key columns                                                                                                                                                                                       |
| --------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `institutions`              | Banks, finance companies, cooperatives, brokers…                  | `origin` (`pack` \| `user`), `tenant_id?`, `jurisdiction_code`, `pack_key?`, `name`, `type` (core institution type), `regulator?`, `group_key?`, `status`, `successor_institution_id?`            |
| `institution_status_events` | Status history (intervened, in resolution, merged…)               | `institution_id`, `status`, `effective_date`, `source`, `tenant_id?`, `recorded_by?`                                                                                                              |
| `accounts`                  | One account or relationship at an institution (or "cash at home") | `tenant_id`, `institution_id?`, `name`, `kind` (`bank`, `brokerage`, `exchange`, `wallet`, `cooperative`, `cash`, `other`), `tracking_mode` (`holdings` \| `transactions`), `ownership_category?` |
| `account_owners`            | Who owns an account, and in what share                            | `account_id`, `household_member_id`, `share_type` (`equal` \| `percent` \| `amount`), `share_value?`                                                                                              |

**What is held**

| Table         | Purpose                                                              | Key columns                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `instruments` | What a position is: a CDA with its terms, a savings account, a bond… | `tenant_id`, `instrument_type` (core), `alias_key?` + `alias_jurisdiction_code?` (e.g. `cda`, `py`), `name`, `currency`, `issuer_institution_id?`, `seniority?` (`deposit` \| `senior` \| `subordinated` \| `sovereign`), `valuation_mode` (`accrual` \| `manual_price` \| `market_price`), `terms` (JSON, validated per type), `terms_version`, `start_date?`, `maturity_date?`, `isin?` |
| `positions`   | A holding of one instrument in one account                           | `tenant_id`, `account_id`, `instrument_id`, `opened_on`, `closed_on?`, `rollover_of_position_id?`, `transferred_from_position_id?`, `is_secondary_market_acquisition`                                                                                                                                                                                                                     |

**What happened (full history)**

| Table                | Purpose                                            | Key columns                                                                                                                                                                                                                       |
| -------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activities`         | Append-only ledger                                 | `tenant_id`, `account_id`, `position_id?`, `type`, `activity_date`, `quantity?`, `amount` + `currency`, `fee_amount?`, `fx_rate_id?`, `expected_cashflow_id?`, `reverses_activity_id?`, `idempotency_key?`, `note?`, `created_by` |
| `expected_cashflows` | Payments the terms say are due (coupon, principal) | `tenant_id`, `position_id`, `kind` (`coupon` \| `principal`), `unadjusted_date`, `due_date`, `amount` + `currency`, `status` (`expected`, `paid`, `partial`, `late`, `missed`, `cancelled`), `terms_hash`                         |

**Balances only (no history)**

| Table                | Purpose                                   | Key columns                                                                                                                                         |
| -------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `holdings_snapshots` | "On this date, this position was worth X" | `tenant_id`, `position_id`, `as_of_date`, `principal_amount` + `currency`, `accrued_interest_amount?`, `quantity?`, `source` (`manual` \| `import`) |

**Exchange rates**

| Table      | Purpose                                               | Key columns                                                                                                                                          |
| ---------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fx_rates` | Rates from providers, plus manual rates per household | `origin` (`provider` \| `manual`), `tenant_id?`, `source` (e.g. `frankfurter_bcp`, `manual`), `base`, `quote`, `rate_date`, `rate`, `published_date` |

Activity types (`snake_case`): `deposit`, `withdrawal`, `buy`, `sell`, `interest`, `dividend`, `fee`,
`tax_withholding`, `transfer_in`, `transfer_out`, `redemption`, `insurance_payout`, `claim_recovery`,
`write_down`. Liabilities, valuables and real estate are **instrument types**, not activity types.

### Rules

1. **Shared and household data in one table** (`institutions`, `institution_status_events`, `fx_rates`):
   shared rows (from packs, providers or the operator) have no `tenant_id`; rows a household adds have one.
   For `institutions` and `fx_rates`, a `CHECK` ties `origin` to it (`origin = 'pack'`/`'provider'` ⇔
   `tenant_id IS NULL`). Repositories return the shared rows plus the caller's own, never another
   household's. This is the only exception to "`tenant_id NOT NULL`", and each such table gets a
   cross-household test.
2. **Who can change an institution's status: any household, for itself.** Status lives only in
   `institution_status_events` (the `institutions.status` column is a cache of the official status), and
   each event is either:
   - **household-only** (`tenant_id` set): any household member can mark any institution, official or
     user-added, as intervened, in resolution, merged, etc. It applies to that household alone, right
     away. Nobody has to watch the news for Tego to work.
   - **official** (`tenant_id` null): recorded by the instance operator or a status feed (later, the
     cloud's intervention watch). It applies to every household.

   A household's effective status for an institution is the **latest event by effective date** among the
   official events and its own; on the same date, its own wins. The UI labels the origin ("Marcado por
   vos" / "Oficial"). When an official event arrives after a household's own, Tego shows the official one
   and offers to remove the household's marking. One household can never change what another sees.
   Phase 2 failure details (official exchange rate, payout tranches) follow the same pattern.
   **Official events notify the affected households.** When an official event is recorded, every
   household with a position at that institution gets a notification: in-app always, plus email where
   email is configured. It tells them what changed, which of their accounts are affected and what to do
   next (review coverage, check balances, record payouts as they arrive). Households that had already
   marked it themselves are told the official status now confirms (or differs from) theirs.
   Notifications are delivered once per household and event (idempotent); they're built with the Phase 2
   alerts.

3. **Balances-only first:** a `holdings` account has positions and `holdings_snapshots`, but no
   activities. Its instruments may have minimal terms (type, currency, optionally rate and maturity).
   Switching to `transactions` turns the latest snapshot into opening activities (ADR-0009).
4. **Append-only ledger:** activities are never updated or deleted for financial meaning. A correction is
   a reversing activity (`reverses_activity_id`) plus a new one. A **database trigger** rejects `UPDATE`
   and `DELETE` on activities (except account deletion requested by the user, which runs with an explicit
   bypass in one transaction).
5. **Soft delete** (`deleted_at`) for accounts, positions and instruments, so users can undo.
6. **Money** is `numeric(28,10)` + `char(3)` everywhere. **Dates** are `date`. Every converted amount
   points at its `fx_rates` row.
7. **Instrument terms** are JSON validated by a Zod schema per instrument type, versioned by
   `terms_version`. Fields that are queried often (`start_date`, `maturity_date`) are also stored as
   columns. The fixed-income terms schema itself is defined with the engine in step 1.3.
8. **Joint ownership:** shares in `account_owners` drive net-worth attribution. Coverage uses them only
   when the scheme says `pro_rata_by_ownership` (ADR-0007). PY splits joint accounts equally regardless.
9. **Traded CDAs:** `is_secondary_market_acquisition` records whether a position was bought from another
   holder, so the failure simulator can warn about payout delays (backlog).
10. **Indexes:** every tenant-owned table has an index starting with `tenant_id`, and foreign keys used
    in queries are indexed. Imports use `idempotency_key` (unique per tenant).

## Consequences

- Bruno's flow (step 1.2) needs only institutions, accounts, account owners, instruments, positions and
  holdings snapshots.
- Ana's flow (step 1.4) adds activities and expected cashflows on the same positions.
- Phase 2 reads positions, owners, instruments, snapshots or activities, and FX rates. It needs no new
  core tables, only resolution events, insurance payouts and claims.
- New glossary terms: `householdMember`, `holdingsSnapshot`, `accountOwner`, `rollover`.

## Alternatives considered

- **Separate tables for shared and household-added institutions.** Accounts would then need two optional
  foreign keys and every query a union. A single table with a checked `origin` is simpler.
- **One table per instrument type.** Each new type would need a migration. A typed JSON `terms` column,
  validated by Zod, keeps the core generic.
- **Storing balances on accounts instead of positions.** Coverage depends on instrument type (deposits vs
  bonds at the same bank), so balances must live per position.

## Addendum (2026-11-16): undoing a status marking

This extends rule 2 without changing it.

- **A household can undo its own marking.** The event gets `retracted_at` / `retracted_by`: it stays in
  the history (who marked, who undid, when) but no longer counts toward the household's status.
- **A household can't delete an official event**, because it belongs to everyone. To disagree, it records
  its own status (e.g. `active`) dated on or after the official one, which wins for that household only.
- **The operator can retract a mistaken official event.** Every household that was notified gets a
  correction notification (Phase 2 alerts).
