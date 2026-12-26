# ADR-0031: Who issued a product, and correcting mistakes

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

Two things were missing once a product had been added:

- ADR-0027 and ADR-0028 follow the institution that **issued** a deposit or bond, but nothing let a household say it
  wasn't the one that keeps it. A deposit kept at a broker was treated as the broker's.
- A typing mistake stayed for good: terms couldn't be corrected, and nothing could be renamed or deleted.

Every column already exists, so there's no migration.

## Decision

### 1. The issuer

- Deposits and bonds take an optional issuer, in both forms and in the import file (a new optional column). Empty means
  the account's institution, and choosing that institution stores nothing.
- It can be changed later, except while the issuer is failed: the failure's amounts depend on it.
- Everything else already followed the issuer: coverage, concentration, simulations, failures and moves.
- Two things on the account page depended only on the account's institution, and now also look at the issuers of what's
  kept there: the ownership categories to choose from, and a member's links with an institution.
- An account still has **one** ownership category, used for every scheme that needs one.

### 2. Correcting terms

- For typing mistakes. A deposit that really changed is renewed.
- Currency and product type can't be corrected: they decide what the rest means. The product is deleted and added again.
- Payments not received are worked out again (ADR-0020). **Recorded payments never change**, so a correction is refused
  when one wouldn't fit the new terms:
  - its date is no longer a payment date;
  - it was recorded as partial, since what's missing was measured against the old amount;
  - it returned the principal, and the principal changes.

  The person undoes that payment, corrects the terms and records it again.

- The terms of a renewal can be corrected, but not its start date, which is when the previous deposit was paid. A
  deposit that was already renewed can't be corrected: the renewal was worked out from it.

### 3. Deleting

- Deleting hides a product (`deleted_at`) and it stops counting on every date. Nothing is removed from the database, so
  the ledger stays append-only.
- It's refused, saying what to undo first, for products with recorded payments, renewed or being a renewal, moved from or
  to another institution, or part of a failure. That way nothing with history disappears by accident.
- An account can be deleted once it has no products, including closed ones, which hold the history of others. Own
  coverage assigned to it stops naming it.

### 4. Audit

Corrections and deletions are written to `audit_events`, in the same transaction. They store ids and codes, never names
or amounts.

## Consequences

- A renewal can't be undone yet, so a deposit renewed by mistake stays.
- Correcting terms recalculates past returns, as it should: the old ones came from a mistake.
- Only the household's own login can do this. The public API still only reads.

## Alternatives considered

- **Changing recorded payments to fit the new terms.** It would rewrite what the household said it received.
- **Deleting payments with their product.** Quicker, but one click would lose a history that can't be rebuilt.
- **Keeping every version of the terms.** Useful for auditing, but nobody has asked for it, and it needs a new table.
