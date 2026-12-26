# ADR-0027: Coverage, exposure and institution failures (Phase 2 design)

- **Status:** accepted (each migration in section 6 is shown to the owner before it is applied)
- **Date:** 2026-12-24

## Context

The packs describe deposit-insurance rules as data (ADR-0007, ADR-0017), but nothing evaluates them yet.
Phase 2 answers three questions: how much of my money is covered, what happens if an institution fails, and
what do I do and record when it does.

Reading the code against those questions shows what's missing:

- An account always gets a single owner, although `account_owners` supports several. A co-owner who isn't in
  the household can't be recorded.
- Debts can't be entered, so netting has no input. `liability` exists as an instrument type, but
  `calculateNetWorth` would add it instead of subtracting it.
- Nothing records that a deposit is fully covered because of its purpose, or that a person is excluded from
  coverage at an institution.
- Failures have a status history, but no resolution date, exchange rate, payouts or claims.

## Decision

### 1. One pure evaluator in core

`evaluateSchemeCoverage` takes positions already valued on `asOf`, their owners, debts, the scheme with its
overrides, parameter series, exchange rates and earlier insurance payouts. It has no I/O and no country names.
For each scope unit (a person at an institution, plus the ownership category or account if the scheme says so):

1. **Choose the rules** in force on `asOf`: the scheme version, active overrides and parameter value.
2. **Set aside what isn't eligible**, with a reason: institution isn't a member, instrument type isn't
   covered, excluded party. A type in neither list counts as not covered.
3. **Take the covered base** (principal, principal plus accrued interest, or market value). Accrued interest
   outside the base is uncovered.
4. **Split joint accounts** by the scheme's method, never by the household's own shares unless the method is
   `pro_rata_by_ownership`.
5. **Convert** to the cap currency.
6. **Net debts**, if the scheme does. When the source doesn't say which deposits a debt reduces first, use the
   order that gives the lower covered amount, and say so on screen when it changes the result.
7. **Separate deposits with full coverage** by purpose; they don't use up the cap.
8. **Apply sub-caps, co-insurance, the cap (or override) and global limits**, in that order for
   `eligible_balance` co-insurance. For `capped_amount`, the ratio applies after the cap.

The result for each unit is **covered + netted + uncovered = total**. Netted is separate because that money
isn't lost: it pays off a debt. Each uncovered amount keeps its reason, and each result names the scheme
version, its rules hash, the cap, the rates used and the sources.

Amounts per position are allocated pro rata, for display only. Totals are rounded once, to the cap currency's
minor units; the largest remainder absorbs the difference so the parts always add up.

**Unknown is never shown as uncovered or covered.** A missing exchange rate, value, ownership category or
scheme version for that date gives an `undetermined` amount with its reason, and the screen asks for what's
missing. For example, the `PY-FGD` data starts on 2025-07-01, so earlier dates are undetermined.

Before a failure, conversions use the latest rate on or before `asOf` and are labeled as an estimate. After a
failure, they use the rate the scheme prescribes.

### 2. Coverage is computed on read

Coverage is calculated per request from the ledger. ADR-0009 planned stored snapshots; we add them only when a
screen needs coverage history or measurements show it's slow. Until then there's no cache to go stale after a
new balance, rate or pack.

### 3. Which institution counts

- **Coverage of deposits** follows the **issuer** (`issuer_institution_id`), or the account's institution when
  there's no issuer. A time deposit held through a broker is a deposit at the bank that issued it.
- **Custody protection** (a scheme whose base is `market_value`) follows the **account's** institution.
- **Exposure** to a bond follows its issuer, and subordinated debt is flagged on its own.
- Cash at home has no institution. It appears as "outside institutions", not as uncovered.

### 4. Exposure, alerts and rebalancing

The exposure view sums covered and uncovered amounts per person, institution and group, plus the uncovered
share of net worth. Alert rules: over the cap, too much in one institution, subordinated debt above a
threshold, savings with no coverage, institution status changed, missed payment, global limit almost used.
Thresholds are household settings. Alerts are in-app, and in email where it's configured.

The rebalancing helper says how much is over the cap, never where to move it.

As built in step 2.4:

- Alerts are checked when the home page, the alerts page or `GET /api/v1/alerts` is opened, and once a day by
  the `exposure` job. Checking twice changes nothing.
- An alert closes when its cause is gone. If data is missing (a rate or a value), the affected rules can still
  open alerts but never close them.
- The default thresholds, 50% in one institution and 10% in subordinated debt, are product defaults, not
  regulatory numbers.
- The operator records an official status with `pnpm institutions:set-status` and withdraws a mistaken one with
  `--retract`. Households that were alerted see a correction for 30 days.
- Not built yet: email (no sender exists, and one needs a new dependency); a warning before a global limit is
  used up (no pack defines one; going over it does alert); marking a status from the app (step 2.6).

### 5. Failures

- **What-if first.** Simulating a failure needs no new tables: it runs the evaluator with a hypothetical
  resolution date, then applies the scheme's payout ordering and deadlines. It warns about possible delays for
  deposits bought on the secondary market.
  As built in step 2.5: the simulated date is always today. Deadlines are calendar days from the resolution
  date: the central bank's FAQ (https://www.bcp.gov.py/preguntas-frecuentes-fgd) gives up to 30 days from the
  start of the resolution, which matches the 15 days plus 15 of extension in the law. The same FAQ says the
  fund pays the holder in the institution's records and that secondary-market purchases must be registered
  there, so a time deposit can be marked as bought from someone else. A bond held at another institution is
  shown apart: that institution's failure is a different risk.
- **Real failures** are resolution events, official or household-only, with the same visibility, precedence
  and retraction rules as status events (ADR-0016 rule 2).
- **Freeze:** from the resolution date, accrual stops and expected payments are paused. This is derived from
  the event, so retracting a mistake restores everything.
- **Outcomes** can be combined:
  - _Transfer to an acquirer:_ new positions linked by `transferred_from_position_id`. Schedule and returns
    continue, and exposure moves to the acquirer.
  - _Cash payout:_ tranches with cumulative ceilings, net of debts already deducted.
  - _Claim:_ the uncovered remainder becomes a `claim` instrument with a recovery estimate. Write-downs and
    recoveries are ledger activities, so realized losses reach returns.

### 6. Database changes

New migrations only; no existing row changes meaning.

| Step | Change                                                                                                        | Why                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 2.2  | `account_owners`: `household_member_id` becomes optional; add `external_name`; a `CHECK` requires exactly one | Co-owners outside the household affect the split             |
| 2.2  | `positions.deposit_purpose` (optional)                                                                        | Deposits covered in full by purpose                          |
| 2.2  | `depositor_exclusions` (`tenant_id`, `household_member_id`, `institution_id`, `exclusion`)                    | Excluded parties, e.g. a bank's director                     |
| 2.4  | `alerts` (`tenant_id`, `rule`, subject, `dedupe_key`, read and resolved dates) and `alert_settings`           | One alert per household and cause                            |
| 2.6  | `resolution_events` (optional `tenant_id`, institution, date, acquirer, exchange rates, source, retraction)   | The facts of a failure                                       |
| 2.6  | `resolution_payout_tranches` (event, order, date, cumulative ceiling, whether debts are deducted)             | Payouts announced in parts                                   |
| 2.6  | `insurance_payouts` (`tenant_id`, event, `household_member_id`, amount, date, `reverses_payout_id?`)          | Payouts belong to a person, not to one position; append-only |
| 2.7  | `household_schemes` and `household_scheme_assignments`                                                        | User-defined coverage (ADR-0007), always shown separately    |

**Debts need no new table.** A debt is a position with a `liability` instrument, in an account at the
institution it's owed to, with a positive balance. Net worth changes to subtract it, in step 2.2.

Steps 2.6 and 2.7 get their own short ADR with final columns before their migrations are written.

### 7. Build order

| Step | Delivers                                                                                    |
| ---- | ------------------------------------------------------------------------------------------- |
| 2.1  | Evaluator in core, with the golden and property tests below. No screens or database changes |
| 2.2  | Co-owners, debts, deposit purposes and exclusions: migration, services and forms            |
| 2.3  | Coverage service, coverage screens and API, with the source behind each number              |
| 2.4  | Exposure rules and alerts, including official status changes                                |
| 2.5  | What-if simulator                                                                           |
| 2.6  | Real failures: freeze, transfer, payouts, claims                                            |
| 2.7  | User-defined coverage                                                                       |
| Next | Plain-language guide for people who use Tego (`docs/how-it-works.md`). See below            |
| 2.8  | Demo data per pack, then the public coverage calculator                                     |
| Last | The guide as pages inside the app (`/docs`), once phase 2 is done. See below                |

Each step is split into commits of under about 400 lines.

The owner added these documentation items on 2026-12-26. Each one starts only with the owner's go-ahead:

- **Plain-language guide**, after 2.7 and before 2.8: `docs/how-it-works.md`, for people who use Tego, not
  developers. One section per topic: accounts and deposits, coverage, one's own coverage, institution failures
  (with payments, claims and moving deposits), debts, alerts, and glossary. It says what Tego does, what it doesn't,
  and small behaviours that today are only in the code or tests, such as choosing the ownership category again after
  moving a US account.
  - Every statement is checked against the code and tests, not only the design notes. The owner is told about any
    disagreement.
  - Spanish (voseo) and English, with the same structure. Each section links to its design note.
  - Legal figures not confirmed with an official source are marked. No investment advice and no other products' names.
  - It's updated after 2.8 if the demo data changes anything.
- **Going online is the last step** (owner, 2026-12-26): publishing Tego at a public address, once planned for this
  phase, waits until phases 3 and 4 are done. Until then it runs locally.
- **Docs pages inside the app**, when phase 2 is done: the guide at `/docs`, one page per section with a side menu, in
  both languages and with our design system. Readable without signing in, and included when self-hosting. The guide is
  the only source of the text. A short design note comes first, covering how the pages are built, whether search is
  needed and any new dependency, and is shown to the owner before building.
- **Again when phase 3 is done, and again when phase 4 is done:** the guide is updated with what that phase added or
  changed, and `/docs` gets the matching pages, in both languages and under the same rules as above. A phase isn't
  finished until its part of the guide and its pages are.

### 8. Tests, written first

Paraguay, with a cap of ₲228,300,000 (75 × ₲3,044,000):

| Case                                                         | Covered                   | Uncovered  |
| ------------------------------------------------------------ | ------------------------- | ---------- |
| ₲300M deposits, ₲50M loan at the same bank                   | 228.3M (netted 50M)       | 21.7M      |
| USD 50,000 at ₲6,060 = ₲303M                                 | 228.3M, paid in guaraníes | 74.7M      |
| ₲200M deposits + USD 20,000 subordinated bond                | 200M                      | whole bond |
| ₲150M at each of two banks                                   | 300M                      | 0          |
| ₲100M at a cooperative                                       | 0                         | 100M       |
| Joint ₲400M (A and B) + ₲100M of A alone                     | A 228.3M, B 200M          | A 71.7M    |
| ₲200M + ₲8M accrued                                          | 208M                      | 0          |
| ₲225M + ₲10M accrued                                         | 228.3M                    | 6.7M       |
| ₲400M during a full-coverage override; the day after it ends | 400M; then 228.3M         | 0; 171.7M  |
| ₲300M foreign-trade guarantee deposit                        | 300M                      | 0          |
| ₲500M at the State-guaranteed bank                           | 500M                      | 0          |

United States: $300k single plus $300k joint with two owners (single: $250k covered, $50k uncovered; joint:
$150k covered per owner); accrued interest counts toward the $250k; a broker account uses the custody scheme
and its cash sub-cap, and a fall in market value is never "covered".

Also: a synthetic scheme with a global limit across institutions, both co-insurance variants, and a transfer
and tranche schedule in step 2.6.

Properties checked with random inputs: the parts add up to the total; covered never exceeds the cap (except
full-coverage cases); adding a deposit never lowers covered; adding a debt never raises it; the order of
positions never changes the result.

## Questions answered by the owner

1. **Debts and fully covered deposits: answered, with one detail unconfirmed.** Debts are subtracted from
   what the institution owes the person (owner, 2026-12-24). Ley 2334/03, Art. 1 e, agrees: all of a person's
   deposits are offset against their debts, and the guarantee applies to what's left. It doesn't say which
   deposit is reduced first. That only matters when ordinary deposits exceed the cap: with a ₲300M
   foreign-trade guarantee deposit, ₲300M in savings and a ₲50M loan, covered is ₲478.3M or ₲528.3M. We show
   the lower one, marked `todo_verify`.
2. **Computing on read: accepted if it's fast** (owner, 2026-12-24). Step 2.3 measures it with a large
   household before the screens ship. If it's slow, we store snapshots as ADR-0009 planned.
   Measured on 2026-12-24 against a local Postgres (median of 9 runs, half the products valued from their
   terms, 40 shared accounts): 24 ms for 100 products, 100 ms for 500, 397 ms for 2,000. No snapshots needed.
3. **Co-owners outside the household: accepted** (owner, 2026-12-24). They're stored by name only, and only the
   household's shares count toward its net worth.

## Consequences

- Steps 2.1 to 2.5 give a useful coverage answer and simulator before any failure bookkeeping exists.
- The scheme rule format doesn't change. If a case doesn't fit, we stop and extend it with an ADR.
- Net worth changes for accounts with an outside co-owner, and wherever a debt is entered.
- Paraguay's covered accrued interest and payout currency still await an official publication. Screens show
  them as unconfirmed, and the public calculator shouldn't launch without that notice.
- US results stay labeled as unverified. Trust accounts remain simplified (ADR-0007).

## Alternatives considered

- **Coverage in SQL or inside services.** Harder to test, and the public calculator couldn't reuse it.
- **Counting netted debts as uncovered.** It overstates the loss: the debt is paid off.
- **Treating missing data as uncovered.** It looks cautious, but it invents an answer.
- **A separate debts table.** A second path for balances, currencies and owners that positions already handle.
- **Building real failures before the simulator.** The larger data model would delay the most useful screens.
