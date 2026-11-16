# ADR-0003: Money, decimals and minor units

- **Status:** accepted
- **Date:** 2026-11-15

## Context

Tego computes coverage caps, interest accruals, and payouts that users compare against bank
statements. Binary floating point (`0.1 + 0.2 ≠ 0.3`) and silent currency mixing are unacceptable.
Currencies differ in minor units: PYG has 0, USD 2, BHD 3, CLF 4.

## Decision

- **One decimal constructor.** `Decimal` in `@tego/core` is a decimal.js clone with 40 significant
  digits, half-even default rounding, and plain-digit `toString()`. Lint forbids importing `decimal.js`
  anywhere else.
- **`Money` is a value object** `{ amount: Decimal, currency: CurrencyCode }`. It's created from a decimal
  string or a `Decimal`, never a JS number. Arithmetic goes only through helpers (`addMoney`,
  `subtractMoney`, `multiplyMoney`, `sumMoney`, `compareMoney`…). Mixing currencies throws an
  `InvariantViolationError("currency_mismatch")`, because it's a programming bug, not a user error. FX
  conversion is a separate, traceable operation (Phase 1).
- **Round only at boundaries** (display, payouts, persisted cashflows) with `roundMoney`. It defaults to
  the currency's minor units and half-even rounding; other modes (`half_up`, `down`, `up`) must be
  declared explicitly.
- **Minor units come from ISO 4217 List One.** `scripts/generate-currency-table.mjs` generates them from
  the official XML, and the publication date is embedded in the generated file. Codes without numeric
  minor units (metals, test codes) are excluded.
- **Rates are fractions** (`Rate`, branded `Decimal`): 9.5% is `0.095`. Converting to and from percentages
  happens only at the edges (`fromPercent`, `toPercent`).
- **Persistence:** money uses `numeric(28, 10)` + `char(3)` (40 significant digits comfortably cover
  it). The API serializes amounts as strings.

## Consequences

- Money results are exact and reproducible. Every rounding step is visible in the code.
- Arithmetic is more verbose than with plain numbers. That's an accepted cost.
- Updating ISO 4217 means regenerating one file from the official list.

## Alternatives considered

- **Integer minor units (bigint cents).** Rates, shares, and accruals need more precision than minor
  units allow, and intermediate rounding is exactly what we want to avoid.
- **A dedicated money library.** The common ones are based on integer minor units, so they have the
  same precision issue, and they add an abstraction we'd still need to wrap.
