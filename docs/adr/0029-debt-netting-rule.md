# ADR-0029: Which debts a scheme deducts

- **Status:** accepted (owner, 2026-12-25)
- **Date:** 2026-12-25

## Context

The scheme rule `nets_debts` (ADR-0007) was yes or no, and "yes" deducted every debt. Press reports on a real
failure say Paraguay's Ley 7745/2026 deducts only **overdue** debts, at least from the advance (ADR-0028 §9). The
older law treats all debts as due. We haven't read the official text of the new laws.

It matters: with ₲300M in deposits and a ₲50M loan of which ₲2M is overdue, deducting everything leaves ₲21.7M
uncovered; deducting only what's overdue leaves ₲69.7M uncovered and ₲48M still owed.

## Decision

1. `nets_debts` becomes **`debt_netting`: `none`, `overdue` or `all`**. Existing values keep their meaning: no is
   `none`, yes is `all`.
2. A debt's balance can include the **overdue amount**. Empty means it's up to date. It's stored with each
   dated balance (`holdings_snapshots.overdue_amount`), because it changes over time.
3. **Paraguay stays on `all`,** the only rule we can trace to an article (Art. 1 e), now marked `todo_verify`.
4. **While `all` is unconfirmed, Tego also works out `overdue`** and shows both results if that would leave more
   money uncovered. The warning disappears when the source is confirmed.
5. Payment stages of a real failure carry their own debt rule (ADR-0028), so an advance can differ from the
   guarantee.

The migration converts the rules already stored. The next seed refreshes their hash and sources.

## Alternatives considered

- **Switching Paraguay to `overdue` now.** It would follow press reports over the article we can cite.
- **Showing only the worse result.** It would replace a rule with a source by one without.
