# ADR-0030: Coverage a household defines

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

A household can have protection no pack knows about: a regional guarantee, a private policy, an institution's own
guarantee, or the official insurance of a country without a pack. ADR-0007 decided the principles: the same rule
format, stored per household, assigned to institutions or accounts, and always shown apart from official coverage.
ADR-0027 asked for a short ADR with final columns before the migration.

Two things were left open: how it combines with official coverage, and what it changes elsewhere.

## Decision

### 1. It covers what official coverage leaves out

Official coverage is worked out first and never changes. The household's own coverage then applies to **what's left
uncovered** of each assigned product, per person. If no official scheme is known for the institution, it applies to
the whole amount, and official coverage still shows as unknown.

So no money is counted as covered twice, and removing one's own coverage never moves an official number.

If two of them reach the same product, they apply in the order they were added, each on what the previous one left.

### 2. A short form, the full rule format

The form asks only for what people know from a policy or a guarantee:

| Asked                             | Rule                       | Default                             |
| --------------------------------- | -------------------------- | ----------------------------------- |
| Name, and who guarantees it       | columns                    | Guarantor optional                  |
| Currency and limit, or no limit   | `cap`                      | None: it must be entered            |
| Percentage covered                | `coinsurance`              | 100%                                |
| Limit per person, or per account  | `scope`                    | Per person at each institution      |
| Whether interest is covered       | `covered_base`             | Yes                                 |
| Which products                    | `covered_instrument_types` | Savings, checking and time deposits |
| From when, until when             | columns                    | From today, with no end             |
| Where it applies                  | assignments                | At least one institution or account |
| Where it's written (text or link) | `source`                   | Optional                            |

It's saved as one complete version, checked by the same validation as packs, so the evaluator has one input type.
Rules the form doesn't ask for take their neutral value: no debts deducted, no excluded parties, equal shares in
joint accounts, no global limit. The API accepts the same fields as the form, not the whole format.

When the terms change on a date, the household ends the old one and adds another. Editing is for fixing mistakes.

### 3. What it changes elsewhere

- **Coverage** shows it on its own line, "covered by your own coverage", with its name. Totals keep official and own
  amounts apart: covered, covered by your own, and uncovered by either.
- **What-if** shows it on its own line too, without a payment deadline, since nobody confirmed one.
- **Real failures:** it isn't in the proposed split and doesn't count in net worth on its own. A guarantor may not
  pay. The household can count on it through what it expects to recover (ADR-0028 §5), and records what arrives.
- **Alerts** still follow official coverage, and say how much the household's own covers.
- If the guarantor is the institution itself, Tego warns that this protection may be lost if it fails.
- No advice: Tego doesn't say whether it's worth having, or how reliable the guarantor is.

### 4. Database

One migration, two new tables. No existing table changes.

| Table                          | Columns                                                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `household_schemes`            | `id`, `tenant_id`, `name`, `guarantor_name?`, `guarantor_institution_id?`, `currency`, `effective_from`, `effective_to?`, `rules` (jsonb), `rules_hash`, `source` (jsonb), `created_by?`, timestamps, `deleted_at?` |
| `household_scheme_assignments` | `id`, `tenant_id`, `household_scheme_id` (cascade), `institution_id?`, `account_id?`, timestamps                                                                                                                    |

- Checks: `effective_to` isn't before `effective_from`; an assignment has exactly one of institution or account; a
  guarantor is an institution or a name, not both.
- Unique: one assignment per scheme and institution, and per scheme and account.
- Coverage isn't stored (ADR-0027 §2), so there's nothing to recalculate.

### 5. Build order

| Step | Delivers                                                                      |
| ---- | ----------------------------------------------------------------------------- |
| 2.7a | Core: own coverage on what's left, with tests. No screens or database changes |
| 2.7b | Migration, services and API                                                   |
| 2.7c | Form and list; coverage, what-if and alert texts                              |

As built: the public API shows own coverage in `/coverage`, `/coverage/what-if` and `/alerts`, but can't add or change
one. Every public route only reads today, and the first one that writes needs a decision about its security. The input
schema is ready for it.

### 6. Tests, written first

One person, ₲300M in time deposits, no debts. Paraguay's cap is ₲228.3M. All own-coverage figures are made up:

| Own coverage                        | Official | Own    | Uncovered |
| ----------------------------------- | -------- | ------ | --------- |
| None                                | 228.3M   | 0      | 71.7M     |
| Up to 50M                           | 228.3M   | 50M    | 21.7M     |
| Up to 100M                          | 228.3M   | 71.7M  | 0         |
| 50% of the balance, up to 100M      | 228.3M   | 35.85M | 35.85M    |
| Up to 50M, no official scheme known | Unknown  | 50M    | 250M      |

Also: assigned to one of two accounts at the same bank; two people sharing an account; a limit in another currency,
with and without a rate; before it starts and after it ends; two on the same product; two households isolated.

Properties: official amounts are the same with and without own coverage; own coverage is never more than what
official coverage leaves; official + own + uncovered + netted equals the total.

## Questions for the owner

1. **Should an alert disappear when the household's own coverage covers the rest? Answered** (owner, 2026-12-26): no.
   The alert stays and says how much is covered by their own, because Tego can't check it.

## Consequences

- Official numbers can't be inflated by what a household types.
- For institutions without a pack, coverage is useful for the first time, though never shown as official.
- Someone with an unusual policy may not be able to express it with the short form. The stored format allows more, so
  the form can grow without a migration.

## Alternatives considered

- **Applying it to the whole balance, as a second scheme side by side.** With a 50M policy on 300M, both would cover
  the same first 50M and the policy would seem useless, or the money would be counted twice.
- **Showing the full rule format in the form.** It has over 20 rules, and most policies need five.
- **Counting it in net worth after a failure.** It would show money that nobody confirmed.
- **Keeping versions of each one.** Ending one and adding another says the same with one table less.
