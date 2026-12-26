# ADR-0033: Undoing a renewal

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

ADR-0031 let people correct and delete products, except deposits that were renewed. A renewal entered by mistake was
permanent: neither deposit could be corrected or deleted, so their account couldn't be deleted either.

## Decision

- A renewal is undone from the renewed deposit. In one transaction, that deposit is hidden, the money that moved into it
  is reversed in the ledger, and the previous deposit is reopened. No migration.
- Only what the renewal recorded is reversed. Payments the household had recorded before it stay.
- It's refused, saying what to undo first, if the renewed deposit has recorded payments, was renewed again, moved to
  another institution or is part of a failure. A chain is undone one renewal at a time, newest first.
- Afterwards the previous deposit can be corrected, renewed again or deleted like any other.
- It's written to `audit_events`, with ids only.
- A renewal's start date still can't be corrected on its own: it's the day the previous deposit was paid, and changing
  one without the other would leave a gap or an overlap in the return.

## Alternatives considered

- **Editing the renewal in place.** It would need to rewrite the entries recorded on the previous deposit.
