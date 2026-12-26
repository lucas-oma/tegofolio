# ADR-0028: Recording an institution's failure

- **Status:** accepted (each migration in section 7 is shown to the owner before it is applied)
- **Date:** 2026-12-25

## Context

ADR-0027 §5 set the direction for real failures and asked for a short ADR with final columns. The what-if
simulator (step 2.5) already works out what a household would get back. This step records what does happen:
the freeze, the split between insured money and claims, payouts in parts, transfers to another institution,
and recoveries years later.

Three facts in the current code shape the design:

- **Ownership is per account.** If a deposit is shared with someone outside the household, a payout to one
  owner can't be subtracted from the deposit without changing the other owner's part.
- **The ledger already has** `insurance_payout`, `claim_recovery` and `write_down` activities, the `claim`
  instrument type and `positions.transferred_from_position_id`. Nothing uses them yet.
- **Activities can only be corrected by reversal,** which payouts need too.

## Decision

### 1. Three stages

| Stage       | What happens                                                                          | Stored?                      |
| ----------- | ------------------------------------------------------------------------------------- | ---------------------------- |
| **Frozen**  | A resolution event exists. Interest stops and pending payments pause                  | Only the event; rest derived |
| **Settled** | The household confirms the split: insured, netted, claim. Deposits close, claims open | Yes, in one transaction      |
| **Paid**    | Payouts and recoveries are recorded as they arrive                                    | Ledger activities            |

Tego never settles by itself. It proposes the amounts; the household checks them against the authority's
figures, can change them, and confirms.

### 2. The resolution event

- It is official (from the operator, for everyone) or household-only, with ADR-0016's rules: the latest date
  wins, the household's own wins a tie, and retracted events don't count.
- It holds the resolution date, the acquirer if there is one, the prescribed exchange rates, and the source,
  which is required for official events.
- Recording one also records the `in_resolution` status, and retracting it retracts that status. Marking any
  other status from the app, left out of step 2.4, is built here too.
- The institution, date, source, author and retraction are kept only on the status event, so the two can't
  disagree. `resolution_events` adds what the status doesn't have.
- A household that disagrees with an official failure can mark the institution as `active` on the same date.
  Later stages, such as a liquidation, don't end the failure.

### 3. Freeze

Everything issued by the institution is valued on the resolution date from then on, in net worth, coverage and
returns. Payments due after that date show as paused: they're never late or missed, and raise no alert.
From the resolution date, net worth counts only what the insurance is estimated to pay, and shows the rest apart as
"to claim". If that can't be worked out (e.g. a missing exchange rate), it keeps the full value and says so.

Nothing is written, so retracting a mistaken event restores everything.

Only money the institution owes is frozen: deposits, cash and bonds. Fund units, shares and the like belong to the
holder, so they keep their value. A product tracked by balance uses its latest recorded balance. A failed
institution is evaluated apart from the rest, on its own date, so a scheme's limits across institutions aren't
shared between them.

Payments that were due before the resolution date and never arrived are still owed, so they count as accrued
interest in the split. Today's coverage leaves them out; this step fixes that everywhere.

### 4. Settlement

The coverage evaluator runs on the resolution date, with the event's exchange rates. After confirmation, one
transaction:

1. closes the household's positions at the institution on the resolution date;
2. lowers its debts there by the netted amount: each affected debt closes, and what's left of it opens in the name
   of the person who owes it, so undoing never has to repair a balance;
3. opens, for each person in the household, an account at the institution owned only by them, with up to two
   `claim` positions in the payout currency: **insured** (what the insurance owes) and **uncovered** (what's
   left for the liquidation).

The split is kept per person and currency. A joint account that its scheme covers as a whole is divided among its
owners by their shares. Bonds the institution issued but kept at a broker
are left to claim in full.

A co-owner outside the household gets no claim: their part isn't the household's money. The settlement keeps
the scheme version and rules hash, as ADR-0009 requires.

Undoing a settlement reopens the positions and restores the debts. It's only possible while no payout or
recovery counts; those must be reversed first. If an official event is retracted after a household settled,
Tego tells it and leaves the settlement for the household to undo.

### 5. Payouts, recoveries and losses

- A **payout** is an `insurance_payout` activity on the insured claim; a **recovery** is a `claim_recovery` on
  the uncovered one. Each belongs to one person, because the claim does. A payout
  above the insured claim reduces the uncovered one; together they can't go below zero.
- The household can say which product the money arrived in, and its balance goes up. Without that, Tego
  reminds it to update the balance, so the money isn't counted twice or lost.
- **Payout stages** are data on the event: date, the most each person gets in total by then, and who
  gets it (e.g. only people without overdue debts, or with balances up to an amount). Tego shows how much each
  person should receive in each one. They're never part of the scheme's rules.
- **Authorities improvise in a crisis** (owner, 2026-12-25): stages appear one at a time, and amounts and conditions
  change. So stages are optional, can be added or corrected at any time, and are only a guide. A household can
  record any payment on any date, with or without a stage.
  They're ordered by date, with no sequence number, so one can be added in between. Each keeps its own source, and a
  household can add its own to an official failure.
- An **uncovered claim is worth what the household expects to recover.** Lowering that estimate is a
  `write_down`; raising it reverses the write-down and records a new one. The loss reaches net worth and
  returns through those entries.
- Until the household gives an estimate, the uncovered claim counts as zero in net worth but isn't a loss in
  returns: nobody knows yet. Returns follow each settled deposit in proportion to the whole split.
- **Balances the household recorded win.** A payment raises its product's balance only if there's no later one,
  since that one already includes it. Undoing the payment stops at the first balance the household recorded.
- Payments must be undone before the settlement; estimates are reversed with it.
- Closing a deposit and opening its claims are equal and opposite flows, so household returns stay continuous
  and only real losses change them.

### 6. Transfer to an acquirer

A covered deposit moves to a new position at the acquirer, linked by `transferred_from_position_id`, with the
same terms, schedule and returns. From then on it counts toward the acquirer's cap and exposure. If only part of
a deposit moves, the household confirms the new principal from the acquirer's statement, and the rest becomes a
claim. A failure can combine both: an advance in cash first, then a transfer of what's left.

**A transfer can go above the cap,** because the acquirer pays with the failed institution's healthy assets, not
with the fund's money. So a claim, insured or uncovered, can also move to an acquirer after settlement.

How it works:

- **Before the settlement,** whole products move, debts included if the household says so. The expected payments
  move with the deposit, so paid, late and future ones carry on and returns don't notice the failure. The old
  position closes and points nowhere; its receipts stay where they were recorded.
- **After it,** what a person is owed moves, as a `transfer_out` on their claims: like a payout, it takes from the
  insured claim first and then from the uncovered one. It arrives in a product they already have, a new
  savings account, or a new deposit with the terms of a closed one, starting that day. That's how part of a deposit
  moves.
- The new account has the same owners but no ownership category, since each scheme has its own.
- Undoing is possible until something is recorded on the new product, or it closes.

### 7. Database changes and build order

| Step | Delivers                                 | Migration                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.6a | Marking a status or failure; the freeze  | `resolution_events` (`tenant_id?`, `status_event_id`, `acquirer_institution_id?`); `resolution_exchange_rates` (`tenant_id?`, `resolution_event_id`, `base`, `quote`, `rate`)                                                                                                                                                                                                                                         |
| 2.6b | Settlement and claims                    | `resolution_settlements` (`tenant_id`, `institution_id`, `resolution_date`, `scheme_id?`, `rules_hash?`, `confirmed_by`, `undone_at?`, `undone_by?`), one active per household and institution; `resolution_settlement_shares` (`tenant_id`, `settlement_id`, `household_member_id`, `currency`, `insured_amount`, `netted_amount`, `claim_amount`); `positions.opened_by_settlement_id?`, `closed_by_settlement_id?` |
| 2.6c | Payouts, stages, recoveries, write-downs | `resolution_payout_stages` (`tenant_id?`, `resolution_event_id`, `payable_on`, `cumulative_ceiling`, `currency`, `maximum_balance?`, `debt_treatment`: `ignored`, `overdue_deducted` or `debtors_excluded`, `source`)                                                                                                                                                                                                 |
| 2.6d | Transfer to an acquirer                  | None                                                                                                                                                                                                                                                                                                                                                                                                                  |

Only `positions` changes among existing tables: two optional columns. **This replaces ADR-0027's
`insurance_payouts` table:** with one claim per person, payouts are ledger activities. Settlements point at the
institution, not the event, so an official event arriving after a household's own doesn't orphan them.

### 8. Tests, written first

₲300M in time deposits and an overdue ₲50M loan at one bank, no estimate for the claim, an advance of up to
₲121.76M, then a transfer of up to ₲250M more:

| Moment             | Insured claim | Uncovered claim | Debt | Net worth, with the cash received |
| ------------------ | ------------- | --------------- | ---- | --------------------------------- |
| Frozen (estimated) | 228.3M        | 21.7M, worth 0  | 0    | 228.3M                            |
| Settled            | 228.3M        | 21.7M, worth 0  | 0    | 228.3M                            |
| Advance: 121.76M   | 106.54M       | 21.7M, worth 0  | 0    | 228.3M                            |
| Transfer: 128.24M  | 0             | 0               | 0    | 250M                              |

Also: a recovery of ₲5M in the liquidation with no transfer; USD 50,000 paid in guaraníes at the event's rate; a joint deposit with an outside co-owner; an unpaid
coupon due before the failure; a full transfer that keeps schedule and returns, and a partial one; undoing a
settlement; retracting an event before and after settling; two households never seeing each other's records.

Properties: insured + netted + claim equals the frozen value; payouts and recoveries never take the claims below zero; freezing
and retracting changes nothing; settling and undoing changes nothing.

### 9. What a real failure showed (press reports, December 2026)

- **Ley 7745/2026** (4 November) added an advance of up to 40 minimum wages (₲121,760,000) per depositor, on
  account of the guarantee, starting within 24 hours and ending within 5 business days. Reports say it applies to
  new resolutions too: https://oviedopress.com/pena-promulga-ley-que-habilita-anticipos-de-hasta-40-salarios-minimos-a-ahorristas-tras-el-caso-ueno/
- They also say **only overdue debts** are deducted. Our pack deducts all debts. It isn't clear whether this
  covers the whole guarantee or only the advance.
- ₲10M was not a first instalment for everyone: it was the largest balance of the first group paid, which also
  needed to have no debts: https://www.hoy.com.py/nacionales/2026/11/05/bcp-inicia-pago-de-garantias-ueno-bank-proceso-sera-gradual-y-cubrira-todos-los-tipos-de-deposito
- The second stage (December) was a **transfer** to other banks of up to ₲250M per person, on top of the first:
  https://www.lanacion.com.py/negocios/2026/12/04/bcp-inicia-la-segunda-etapa-de-devolucion-de-depositos-tras-la-crisis-de-ueno-bank/
- **Ley 7756/2026** (15 December) also amends the guarantee law. Reports describe asset sales and the order of
  creditors, and none mentions a new cap: https://revistaplus.com.py/2026/12/16/ejecutivo-promulga-ley-que-actualiza-el-regimen-bancario-por-el-caso-ueno-bank/

## Questions for the owner

1. **What is an uncovered claim worth until the household gives an estimate? Answered** (owner, 2026-12-25): zero,
   shown separately as "to claim". Without a failure, deposits always count in full.
2. **Are all debts deducted, or only overdue ones? Answered** (owner, 2026-12-25): each scheme says which
   (ADR-0029). Paraguay keeps "all", unconfirmed.

## Consequences

- One failure touches net worth, coverage, exposure, the calendar, returns and alerts. The freeze goes in one
  shared function so they can't disagree.
- Net worth drops when the failure is recorded, as an estimate; settling makes it final. While frozen, screens
  say the amount isn't final.
- Household returns must learn to value claims; today they only cover deposits valued from their terms.
- The example follows what the press reported for a real failure in November 2026 (section 9). The official texts
  still have to be read before any of it becomes pack data.

## Alternatives considered

- **Payouts subtracted from the original deposits.** Breaks for shared accounts and for deposits paid in another
  currency.
- **Settling automatically when an official event arrives.** The authority's figures can differ from ours, and
  the ledger would change without the household knowing.
- **Storing the freeze on each position.** A mistaken official event would need repairs in every household.
