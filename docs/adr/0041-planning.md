# ADR-0041: Planning (Phase 4 design)

- **Status:** accepted (owner, 2026-12-28; each migration is shown to the owner before it is applied)
- **Date:** 2026-12-28

## Context

Tego says what a household has today and how it got there. Phase 4 looks ahead: where net worth is going, what a goal
needs each month, and whether money lasts in retirement. Nobody knows future returns, and Tego gives no advice.

## Decision

### 1. Rules for every step

- **The person types the assumptions**, and every result shows them. There's no made-up default: an empty return is zero,
  and the page says so. A field can mention a figure from official or the household's own data, with its source.
- What can't be known is named. Results are estimates, never promises or recommendations.
- Only the household's part counts. Money at a failed institution counts for what net worth counts today.
- The math is pure, in `packages/core`. Simulations receive a seeded random source, so equal inputs give equal results.

### 2. Projected net worth (step 4.1)

- Month by month, from today to 1–30 years ahead, in the household's currency at **today's exchange rates**.
- **Deposits and bonds with terms** follow their real schedule: interest accrues, and payments arrive on their dates.
- **Everything else that can grow** (savings, cash, shares, funds, coins, balances) uses one yearly return the person types.
- **Payments and new savings** join that money at the end of their month, and start earning the month after. A deposit that
  matures isn't renewed; step 4.2 covers that.
- **Property and valuables** have their own yearly change. **Debts, claims and what a failed institution owes** stay as
  they are, because when they'll be paid isn't known. Using savings to pay a debt doesn't change net worth.
- Optionally, inflation shows the result in today's money.
- The result is divided into what there is today, what's added, deposit interest, growth, and the change in property. The
  parts add up exactly.
- Taxes aren't estimated. The page says so.
- **What's typed never leaves the browser.** The server sends the deposits' schedule, added up by month; the browser does
  the rest.

### 3. Reinvestment simulator (4.2)

"If I renew all my deposits at X% for N years", per currency, with or without inflation.

### 4. Goals (4.3)

A name, an amount, a date and which accounts count, whole or a percentage. An account's parts can't pass 100%. Shows
progress and how much to save each month.

### 5. Retirement (4.4 and 4.5)

- The calculator starts from yearly spending **in today's money** and a withdrawal rate the person chooses.
- The simulator runs many possible futures and shows a bad, a middle and a good case (10%, 50% and 90%), and how often the
  money lasts. Deposits keep their known payments instead of a random return.
- Taxes on withdrawals and public pensions are left out. A pension can be typed as income.

### 6. Contribution limits (4.6)

Yearly maximums are pack data with a source, unconfirmed until a person checks them.

- `contribution-limits.yaml` had a place in the packs since ADR-0006, but nothing used it. It changes shape: a limit is
  shared by one or more plan types, has one amount per year, and may be higher at some ages.
- An account may have a plan type. Its id ends with the country's code, so the account doesn't need to store the country.
- What a person puts in is written down apart from the ledger, with the year it counts for. It changes no balance.
- The limit is per person, across accounts. A member's birth year is optional and only used for limits by age.
- Left out: income rules, what an employer adds, and health savings accounts, whose limit depends on the health plan.

### 7. Build order

| Step | Delivers                                   | Database change             |
| ---- | ------------------------------------------ | --------------------------- |
| 4.1  | Projected net worth                        | None                        |
| 4.2  | Reinvestment simulator                     | None                        |
| 4.3  | Goals                                      | Goals and their accounts    |
| 4.4  | Retirement calculator                      | None                        |
| 4.5  | Retirement simulator                       | Saved assumptions           |
| 4.6  | Contribution limits                        | Plan type and contributions |
| 4.7  | A design note on plugins; nothing is built | None                        |
| 4.8  | The guide and `/docs`, in both languages   | None                        |

New tables go in the full copy (ADR-0040), with a new version that still loads older copies.

## Consequences

- With one return for everything that isn't a deposit, someone with cash and shares has to type an average.
- Today's exchange rates for decades is a strong simplification. It's better than guessing where they'll go.

## Alternatives considered

- **Suggested returns by type of product.** Easier to fill in, but it looks like a forecast or advice.
- **Assumptions in the page's address,** as with the risk-free rate. What someone saves each month is personal, and
  addresses end up in histories and logs.
- **Renewing deposits by default.** It invents a rate that no bank has offered.

## As built

**4.1 (projected net worth):**

- A page of its own, `/projection`, linked from home. Projects 1, 5, 10, 20 or 30 years. It starts exactly at today's net worth.
- The only figure mentioned is official inflation over the last 12 months published, with its source. It's never filled in.
- A payment that's already late, or a deposit with only late payments left, stays as it is: there's no date to count on.
- A deposit's payment schedule is now generated once per valuation instead of once per date. Twenty 30-year bonds take
  0.23 seconds instead of 3, and net worth over time benefits too.
- The guide explains it in step 4.8, with the rest of the phase.

**4.2 (reinvestment simulator):**

- A page of its own, `/rollovers`, linked from the calendar and the projection. It uses the same schedule as 4.1, but keeps
  each currency apart, so it needs no exchange rates. Each currency has its own rate and inflation.
- Each deposit keeps its rate and dates until it matures. Then it's renewed again and again at the rate typed, for as
  many months as the person says (1 to 120, 12 to start with). Each renewal pays its interest at the end.
- The person chooses whether interest is reinvested or collected. Collected interest counts, but earns nothing.
- What the deposits pay today, on average, is mentioned next to the rate. It's never filled in.
- Deposits with only late payments, or at a failed institution, aren't counted. The page names them.

**4.3 (goals, migration 0018):**

- `goals` has a name, an amount, a currency and a date. `goal_accounts` has which accounts count and how much of each.
- An account's parts can't pass 100% between goals. It involves several rows, so the service checks it and saves one goal
  of a household at a time. Loading a full copy checks it too.
- Progress is never stored. It uses today's net worth values: the household's part, at today's exchange rates, without
  subtracting debts. Money at a failed institution doesn't count, and the page names it.
- What to save each month is what's missing divided by the whole months left. A goal can have an expected yearly return
  (migration 0019), typed by the person and never suggested. The monthly amount then counts what the money there and each
  saving would earn. Progress never counts it.
- Accounts that only hold property can't be chosen. Deleting an account takes it out of its goals.
- The full copy is now version 3. Version 1 copies load without goals, and version 2 ones without their returns.

**4.4 (retirement calculator):**

- A page of its own, `/retirement`. What's needed is yearly spending minus other income, divided by the withdrawal rate,
  all typed and in today's money. Nothing is filled in or suggested.
- When it's reached comes from the same projection as 4.1, up to 50 years ahead: deposits with their real payments, one
  return for the rest. With inflation, both sides are compared in today's money.
- Property isn't counted, because a home isn't spent. Debts are subtracted.
- It doesn't say how long the money lasts; that's step 4.5. The page says so.

**4.5 (retirement simulator, migration 0020):**

- `/retirement/simulator` saves one plan per household (`retirement_plans`) and tries it in 1,000 futures. Results aren't
  saved. The seed is fixed, so the answer only changes when the plan or the money does.
- It goes a year at a time. Deposits pay what was agreed; the rest earns a random return whose logarithm is normal, with
  the average and deviation the person typed. A year's spending is taken out when it starts, at that year's prices.
- It shows in how many futures the money lasts, when it typically runs out in the others, and three cases for each year:
  1 in 10 is below the bad one and 1 in 10 above the good one, in today's money.
- Copies of a household include the plan (copy version 4); older ones load without it.
- Left out: a pension that starts after they stop working, taxes, and years that depend on the one before.

**4.6 (contribution limits, migration 0021):**

- `/contributions`, opened from `/retirement`. An account is marked with a plan type of the enabled packs, and
  contributions are written down by hand. For each person and limit it says what's left or what's over.
- Only the `us` pack has limits: IRAs and 401(k)/403(b) deferrals for 2026 and 2027, from Notices 2025-67 and 2026-66,
  unconfirmed. New ones are added by hand every year.
- A year without a known limit still takes contributions; the page says the limit isn't there yet.
- An account that isn't marked any more keeps its contributions, but they don't count.
- Copies of a household include all of it (copy version 5); older ones load without it.

**4.7 and 4.8:** the plugin design note is ADR-0042. The guide has a new section, planning, and the six pages link to it.
