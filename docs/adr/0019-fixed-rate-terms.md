# ADR-0019: Fixed-rate terms, early redemption and rollovers

- **Status:** accepted
- **Date:** 2026-11-17

## Context

ADR-0016 stores an instrument's terms as JSON, validated per instrument type, and left the fixed-income
shape to step 1.3. Term deposits and bonds differ across countries in coupon frequency, day count,
compounding, business-day rules and, above all, what happens if the holder cancels early.

## Decision

- **Engine terms** (`FixedRateTerms` in core): principal, start and maturity dates, annual rate (a
  fraction), coupon frequency (`monthly` … `at_maturity`), day count (ISDA 2006 §4.16 plus BUS/252),
  compounding (`simple`, or `compound` for a single payment at maturity), business-day convention, and an
  early-redemption rule.
- **Schedules:** coupon dates are generated backwards from maturity, so an irregular period is the first one,
  and month-end dates stay at month end. Interest accrues on unadjusted dates; payment dates move per the
  business-day convention and the instrument's calendar (ADR-0018).
- **Early redemption** is one of:
  - `not_allowed`;
  - `forfeit_interest_days` (it can reach into principal);
  - `reduced_rate` (coupons already paid above it are taken back);
  - `forfeit_accrued_fraction`.

  The engine only **estimates** what cancelling would pay. A recorded redemption activity is the truth,
  and the difference from the expected amount shows as the penalty actually charged.

- **Rollovers:** the new deposit starts on the matured one's payment date. Its principal is the matured
  principal, plus the final interest if it was reinvested. The new rate and maturity come from the
  receipt; the other terms carry over unless changed. Positions link through `rollover_of_position_id`.
- **Stored shape:** `instruments.terms` holds `schemaVersion: 1`, decimals as strings, and
  `calendar: { jurisdictionCode, calendarKey } | null`. The currency is the instrument's column. It's
  validated with Zod in `@tego/db` (`parseFixedRateTerms`), so core stays free of validation libraries. A
  new shape means a new `schemaVersion` and a reader for each old version.

## Consequences

- One terms shape covers time deposits, savings certificates and plain bonds across the region; local
  names stay pack aliases.
- Variable-rate and inflation-linked terms will be new shapes (new instrument types or schema versions).

## Alternatives considered

- **A single penalty formula.** Products differ too much: some can't be cancelled, others lose days of
  interest or switch to a lower rate.
- **Treating the estimate as the amount owed.** Banks apply their own rules and rounding, so the
  recorded amount must win.
