# ADR-0021: Product term defaults in packs

- **Status:** accepted
- **Date:** 2026-11-17

## Context

Fixed-rate terms (ADR-0019) need technical values: day count, business-day convention, compounding, early
redemption and calendar. Most people know only the amount, rate, dates and how often interest is paid.
The usual values depend on the local product: a Paraguayan CDA differs from a US certificate of deposit.

## Decision

- A local product in `instrument-aliases.yaml` may declare `term_defaults`:
  - coupon frequency, day count, compounding and business-day convention;
  - a calendar from the same pack;
  - an early-redemption rule;
  - a `source` (or `todo_verify`), like every other pack value.
- Only fixed-rate instrument types (`FIXED_RATE_INSTRUMENT_TYPES` in core) may declare them. The loader
  rejects unknown calendars.
- The compiled catalog carries the defaults without their sources. The add-deposit form prefills its
  "advanced conditions" from them, and the user can change every value to match the certificate.
- They're conventions for prefilling, not rules: nothing is computed from a default the user didn't
  confirm by saving.

## Consequences

- Screens never hard-code country-specific terms.
- Unconfirmed defaults show up in `docs/verification.md` until checked.

## Alternatives considered

- **Asking every technical field.** It's accurate, but most people can't answer it.
- **Hard-coded defaults per instrument type.** They'd be wrong for some countries and invisible to pack
  maintainers.
