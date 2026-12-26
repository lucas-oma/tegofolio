# ADR-0034: Public coverage calculator

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

ADR-0027 plans a page where anyone can see how much of their money deposit insurance covers, without an account. It's the
quickest way to understand what Tego does. The evaluator in `packages/core` already works without a database, so the
page can reuse it. What's new is a page that strangers can use, which raises two questions: abuse and privacy.

## Decision

### 1. The calculation runs in the browser

- What a person types **never leaves their device**. The server only sends the page with the insurance rules, the list of
  institutions and the official exchange rates, which are the same for everyone.
- With no endpoint that calculates or stores anything, there's nothing to flood with requests. That public data is
  read from the database once an hour at most, however many visits there are.
- Nothing is saved, not even in the browser. Reloading starts again, and amounts never go in the address.

### 2. What it asks

- Country first: Paraguay or the United States. The visitor's language suggests nothing about it.
- Then one line per product: institution, product, amount and currency. Lines can be added and removed.
- The ownership category, only where the institution's insurance uses them, since nothing can be worked out without it.
- Optional, closed at first: how many people share it and a debt at the same institution.
- An institution that isn't on the list can be added by type (bank, cooperative…). In the United States it's
  always by name and type, with suggestions from the official list (ADR-0035).
- Only products insurance has something to say about: deposits, savings, bonds, funds and cooperative savings.

### 3. What it shows

- Per institution: covered, not covered and why, with the same words and bar as the signed-in page.
- For shared accounts, only the visitor's part.
- What can't be worked out, such as a missing exchange rate, is said and never guessed.
- Always visible: that it's an estimate, the date of the rules, their sources, and which are still unconfirmed. It doesn't
  launch without that notice (ADR-0027).
- No advice about where to move money. At the end, one link to create an account, which mentions the
  example household: opening it needs an account.

### 4. Where it lives

- `/calculator`, in both languages, readable without signing in, with its own title and description for search engines.
- Included when self-hosting. `PUBLIC_CALCULATOR=off` turns it off for private installations; it's on by default.

### 5. How it's built

- The evaluation that today sits inside the signed-in service, from products to a result per institution, moves to a
  function without a database that both pages call. The signed-in results can't change: its tests stay as they are.
- The rules travel as the packs' own plain data and go through the packs' schema again in the browser.
- No new dependency and no migration.

### 6. Tests

- The coverage cases in ADR-0027 §8 that the calculator can express, run through it with the same results.
- A browser test in both languages, on desktop and mobile, which also checks that calculating sends no request
  other than for font files.

## Consequences

- We won't know what people calculate, only that the page was visited, if whoever runs the installation counts visits.
- The browser downloads the rules and the calculation code. The page's size is checked before it's published.
- A result can't be shared as a link, since that would put amounts in an address.

## Alternatives considered

- **Calculating on the server.** Simpler to build, but it receives people's balances and needs limits per visitor, which
  means keeping addresses.
- **An example household without signing in.** It shows the app, but doesn't answer "how much of _my_ money is covered?".
- **Asking for an email to see the result.** It would bring contacts, and lose the trust the page is meant to earn.
