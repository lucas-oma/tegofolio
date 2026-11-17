# ADR-0017: Unlimited caps and State guarantees

- **Status:** accepted
- **Date:** 2026-11-17

## Context

The Superintendencia de Bancos' list of supervised entities (20 March 2026) states that deposits at
Paraguayan banks and finance companies fall under the deposit-guarantee fund (FGD), **except** at the
state-owned Banco Nacional de Fomento (BNF), whose obligations are guaranteed by the State (Art. 1 of its
charter). The original brief treated the BNF "like any member bank", which understated its protection.
Other countries have similar cases (public banks or deposits guaranteed by the State in full).

ADR-0007's cap is either a fixed amount or a multiple of a parameter series; neither can express "covered
in full".

## Decision

- Add a third cap type to the scheme format: `{ type: unlimited }`, meaning eligible balances are covered
  in full. It's backward-compatible: existing packs don't change.
- Model a State guarantee as **its own scheme** that applies to specific institutions through
  `member_overrides`, with no member institution types. For Paraguay: `PY-BNF` ("Garantía del Estado al
  Banco Nacional de Fomento").
- `PY-FGD` no longer overrides the BNF as a member: the BNF is outside the FGD.
- What the official list doesn't state (interest, payout currency, netting, how the guarantee would be
  honored) stays `todo_verify` until the BNF charter text is linked. Nothing is guessed.

## Consequences

- BNF deposits show as fully covered, with "Garantía del Estado" as the source, instead of covered up to
  the FGD cap.
- The coverage engine (Phase 2) must handle `unlimited` caps: covered = the eligible balance; global
  limits and co-insurance still apply if a scheme combines them.
- Overrides of type `full_coverage` (temporary emergencies) remain the tool for time-bounded 100% coverage;
  `unlimited` is for permanent guarantees.

## Alternatives considered

- **Keep the BNF as an FGD member.** Contradicts the official list.
- **Show BNF deposits as not covered, with a note.** They'd appear as "uncovered", which is misleading.
- **A very large fixed cap.** It would display a fake limit and break if balances exceeded it.
