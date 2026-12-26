# ADR-0032: Example data

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

A new household sees an empty app. What Tego does best, showing what insurance covers and what happens when an
institution fails, needs several accounts and a failure before there's anything to look at. ADR-0027 plans example data
per country (step 2.8).

## Decision

### 1. A separate household

- "See it with example data" creates a **second household** for the person and opens it. Their own household is never
  touched, so example money can't mix with real money in net worth, coverage, alerts or downloads.
- While it's open, every screen shows a notice: this is example data, go back to yours, delete the example.
- Everything works as in a real household, so people can try things without fear.
- Deleting it removes the whole example household. It's the only household that can be deleted, and only by its owner.
- One example per person. The person's own household stays the default one when signing in.

### 2. Data in each pack

- `demo/household.yaml` in each pack, validated like the other pack files. Adding a country's example needs no code.
- Dates are **days before or after today**, so the example never gets old. Names and labels are in each language.
- **Institutions are invented** and say so in their name ("Banco Ejemplo"). A real institution is never shown as failed.
- Amounts in it are examples, not rules. The caps applied are the pack's own, with their source as always.

### 3. What it contains

- **Paraguay:** a couple with savings and time deposits above the cap, a shared account, a loan at the same bank, a
  deposit in dollars, money at a cooperative, and a bank that failed, with its first payments received and an uncovered
  part left to claim.
- **United States:** accounts in more than one ownership category, a joint account, a broker, and a failed bank whose
  deposits moved to another.

### 4. How it's loaded

- Through the **same services the screens use**, never by writing to tables directly. The example then follows every rule,
  and a test that loads each pack's example also tests those services together.
- If any step fails, the half-made household is deleted.

### 5. Security

- A new column marks a household as an example (`tenants.is_example`): one migration.
- Opening a household changes the session's active one. Membership is still checked against the database on every
  request (ADR-0008), so choosing a household never grants access to it.
- Deleting checks, on the server, that the household is an example and that the person owns it.
- The sign-in library's own endpoint for deleting a household is turned off, since any owner could call it.
- When an example is deleted, sessions that had it open go back to the person's own household.

## Consequences

- People can belong to two households, so the app needs a way to change between them. It's the start of what several
  households per person would need, but nothing else is added now.
- Every new feature should be added to the example when it helps to show it.

## Alternatives considered

- **Loading it into the person's own household.** No migration and no switching, but removing it would mean undoing
  payments, claims and a failure one by one, and any mistake would leave invented money among the real one.
- **A command for whoever runs the installation.** Simple, but the people it's meant to help would never see it.
- **A public example without signing in.** Good for the website, but it needs limits against abuse. It fits better with
  the public calculator.
