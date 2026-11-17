# ADR-0024: Income calendar, maturity ladder and rollovers in the UI

- **Status:** accepted
- **Date:** 2026-11-17

## Context

Step 1.7 adds the views that answer "what will I collect, and when does my capital come back?", and the
"Renovar" action on a matured deposit (the rollover engine is in ADR-0019).

## Decision

- **Income calendar (`/calendar`)** is built from the stored expected payments (ADR-0020). It shows:
  - first, overdue payments (late, missed or partial, due before today);
  - then each of the next 12 months with payments, with interest and principal totals per currency;
  - every payment linking to its deposit.
- **Maturity ladder:** principal not yet repaid, by month, **one chart per currency**, since amounts in
  different currencies can't share an axis.
  - Every month between the first and last maturity is shown, so gaps are visible.
  - Charts use **Recharts** (MIT), the charting library chosen in the stack (ADR-0002). Each chart has an
    accessible table with the same amounts, and privacy mode hides the amounts.
- **Renewing a matured deposit:**
  - **When:** offered once `asOf` is on or after maturity, if the deposit wasn't renewed already.
  - **Terms:** the new deposit's terms come from `generateRolloverTerms` (start on the matured deposit's
    payment date, same conditions unless changed) with the receipt's rate and maturity. Its capital
    defaults to principal plus the final interest when reinvested, and the user can set the amount
    printed on the certificate (for example, after taxes).
  - **In one transaction:**
    - the new instrument and position, linked with `rollover_of_position_id`;
    - the reinvested money recorded as received on the matured deposit's principal (and final interest,
      if reinvested), dated the renewal start;
    - the matured position closed on that date.

    Both positions are then reconciled.

  - **Interest not reinvested** stays a pending payment, to be recorded when it arrives.
  - **Returns of the chain** (the deposit and the ones it renewed) are combined: the money leaving the old
    deposit and entering the new one on the same day cancels out, so XIRR and TWR continue unbroken.
  - Both deposits' pages link to each other.

## Consequences

- Closed (renewed) deposits leave net worth and account lists but keep their history, payments and returns.
- Renewals of renewals form a chain; the page walks it (bounded) to combine returns.

## Alternatives considered

- **Drawing charts by hand with CSS.** It's quicker for one chart, but it would be redone for the next
  chart, and the stack already chose a library.
- **Renewing without recording the money moving.** The household-level XIRR would show a withdrawal
  that never happened, breaking the chain.
