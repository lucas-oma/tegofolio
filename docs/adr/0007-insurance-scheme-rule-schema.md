# ADR-0007: Insurance scheme rule schema

- **Status:** accepted
- **Date:** 2026-11-16

## Context

Deposit-insurance (and investor-protection) schemes differ by country in cap, scope, netting, joint
accounts, exclusions, currency, payout ordering, and resolution. The engine must evaluate any of them
from data. The launch packs must fit without special cases: Paraguay's FGD, the US FDIC with ownership
categories, and SIPC with a cash sub-limit. A Brazil-style global limit must also fit, to prove the
model works before that pack exists.

## Decision

A scheme file holds metadata (`id`, `jurisdiction`, `name`, `law`, `administrator`, `source`), a list of
**versions**, and a list of **overrides**.

**Versions are complete and don't overlap.** Each version restates every rule; nothing is inherited from
earlier versions, and YAML aliases are rejected so blocks can't be shared. Versions are sorted, and every
version except the last has an inclusive `effective_to` before the next one starts.

Rule dimensions (all values are core English enums):

| Rule                                                     | Values / shape                                                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `cap`                                                    | `{type: fixed, amount, currency}` or `{type: parameter_multiple, multiplier, parameter_series_id, currency}` |
| `coinsurance`                                            | optional; `{ratio, applies_to: eligible_balance \| capped_amount}`, ratio in (0, 1]                          |
| `scope`                                                  | `per_person_per_institution` · `per_person_per_group` · `per_person_per_ownership_category` · `per_account`  |
| `aggregation`                                            | `sum_all_eligible`                                                                                           |
| `nets_debts`                                             | boolean                                                                                                      |
| `covered_base`                                           | `principal_only` · `principal_plus_accrued` · `market_value`                                                 |
| `joint_accounts.method`                                  | `equal_shares` · `pro_rata_by_ownership` · `per_account` · `first_holder`                                    |
| `ownership_categories`                                   | optional; each `{id, cap}`. Required when scope is per ownership category                                    |
| `covered_instrument_types` / `excluded_instrument_types` | core instrument types; they must not overlap                                                                 |
| `sub_caps`                                               | optional; a lower cap for some instrument types inside the overall cap                                       |
| `excluded_parties`                                       | `managers_and_directors` · `related_parties` · `controlling_shareholders` · `simulated_or_fraudulent`        |
| `full_coverage_exceptions`                               | deposit purposes covered at 100%: `foreign_trade_guarantee` · `judicial_deposit`                             |
| `global_limits`                                          | optional; `{id, cap, period_months}` per person across institutions                                          |
| `payout_currency`                                        | `deposit_currency` · `scheme_currency`                                                                       |
| `cap_fx_conversion`                                      | optional; `{rate_source, at: resolution_date \| payout_date}`                                                |
| `payout_deadline_days`, `payout_deadline_extension_days` | optional whole numbers                                                                                       |
| `resolution_mechanisms`                                  | `transfer_to_acquirer` · `cash_payout`                                                                       |
| `payout_ordering`                                        | optional; `linear_increment` · `pro_rata` · `first_come`                                                     |
| `member_institution_types`, `member_overrides`           | core institution types; per-institution decisions                                                            |
| `sources`                                                | **one source per rule present**; sources for unknown rules are rejected                                      |

Optional rules are optional because some schemes don't have them (e.g. no statutory payout deadline).
Absence means "this scheme has no such rule", never "same as the previous version".

**Overrides** are time-bounded events on a scheme (`full_coverage` or `cap_override`, with dates, the
excluded parties, and a source), such as an emergency declaration of full coverage. Events specific to
one institution's failure (e.g. tranche schedules) belong to resolution events, not to the scheme.

Caps that depend on indexed values reference **parameter series**: effective-dated amounts in one
currency, each value with its own source. A multiple of a series is enough for every known scheme. We
deliberately avoid a general formula language.

**Co-insurance.** Some schemes cover only a fraction of the balance. `applies_to` makes the order explicit:

- `eligible_balance`: covered = min(ratio × balance, cap), e.g. "90% of the balance, up to X".
- `capped_amount`: covered = ratio × min(balance, cap), e.g. "90% of the first X".

Without `coinsurance`, a scheme covers 100% of the balance up to the cap.

**User-defined coverages (decided now, built in Phase 2).** Users may have protection that no official
pack can know about, such as a local or regional guarantee, a private deposit-insurance policy, or an
institution's own guarantee. A household will be able to define its own coverage with **the same rule
format** (same vocabulary, same validation, complete versions), with these differences:

- It's stored in the database per tenant (`tenant_id`), never in a pack, and it's never shared between
  households.
- It applies to the accounts or institutions the user assigns it to. That's how location-specific or
  product-specific cases are handled, without adding location rules to the engine.
- Sources are recommended but not required, and its origin is recorded as `user_defined`.
- The UI and API always show it **separately** from official coverage ("covered by your own coverage"),
  so official coverage numbers are never inflated by user input.

If a user needs a rule dimension the format doesn't have, that's a signal to extend this schema (with an
ADR) for everyone, not to add free-form logic.

## Consequences

- The PY, US-FDIC, and US-SIPC schemes are expressed without special cases. A global limit and
  co-insurance are expressible for future packs.
- One rule format serves both official packs and user-defined coverages, so the Phase 2 evaluator has a
  single input type.
- Known gap: FDIC trust accounts are insured per beneficiary (up to a limit per owner). For now that's
  modeled as a single category cap and recorded as a verification note. It will be extended (with an
  ADR) when the US coverage engine is built.
- Changing this schema requires an ADR and the owner's approval (AGENTS.md).

## Alternatives considered

- **Version inheritance (deltas).** Files get shorter, but no single version can be audited on its own,
  and an edit can silently change history.
- **Free-form user rules (scripts or formulas)** for custom coverages. They can't be validated or
  explained, and they'd be a security risk. Assigning a structured coverage to specific accounts covers
  the real cases.
- **A formula language for caps** (`"75 * minimum_wage"`). It's more flexible but needs a parser and
  safety review; the structured `parameter_multiple` covers every current case.
