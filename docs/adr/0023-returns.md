# ADR-0023: Returns (XIRR and TWR)

- **Status:** accepted
- **Date:** 2026-11-17

## Context

The brief asks for money-weighted (XIRR) and time-weighted (TWR) returns at position, account and portfolio
level, with a robust solver and XIRR matching a spreadsheet within 0.01%. People compare advertised rates;
Tego should show what they actually earned, after timing and taxes.

## Decision

- **XIRR** (`calculateXirr`, core):
  - the spreadsheet convention, Σ amountᵢ / (1 + r)^(daysᵢ / 365);
  - Newton's method from 10%, with a bisection fallback over (−100%, +100,000,000%);
  - convergence is **relative to 1 + r**, so near-total losses are as precise as any rate;
  - explicit `xirr_invalid_flows` (no investment, no return, or a single date) and `xirr_no_solution`.
- **TWR** (`calculateTwr`, core): chain-linked growth between external flows. It's annualized only for
  spans of a year or more, since annualizing shorter spans exaggerates them.
- **Deposits valued from their terms** (`createFixedIncomeValuation`) are worth, on any date, their
  principal until maturity, plus interest accrued since the last coupon, plus payments earned (on unadjusted
  dates) and not yet settled. So value is exact on every flow date, and TWR is exact too.
- **The holder's flows:** the principal in on the start date, and the **cash received** (interest and
  redemptions, net of reversals). Tax withheld isn't cash received: it settles the payment but lowers
  the value, so **returns are net of taxes**.
- **Levels:** a position, an account, or the household, **per currency**. Mixing currencies needs the
  exchange rate on each flow's date; daily official rates are stored only from step 1.5 on. Balances-only
  products have no recorded flows and aren't included (showing a return for them would be invented).
- **Screens:** the deposit page, the account page and the home page show XIRR ("anual, neto de impuestos")
  and TWR, with glossary hints, and say when there isn't enough data yet.

## Consequences

- A deposit paying monthly at 9.5% shows an XIRR above 9.5%: interest arrives earlier.
- Payments owed but not received count in the value until written off (write-offs come with the resolution
  flow in Phase 2).

## Alternatives considered

- **Floating-point solvers.** They're faster, but they break the "no floats for money" rule and the
  reproducibility of results.
- **One portfolio return converted at today's rate.** It hides FX effects and isn't reproducible.
  Historical rates will come from backfilling official rates (backlog).
