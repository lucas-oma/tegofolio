# ADR-0018: Holiday calendars: source, storage and updates

- **Status:** accepted
- **Date:** 2026-11-17

## Context

Payment dates move to the next (or previous) business day, reconciliation must not flag a payment as late
when the bank was closed, and some countries count interest in business days (BUS/252). Every pack needs an
accurate calendar, kept current as governments move holidays by decree, sometimes weeks ahead. This must
work in the open-source, self-hosted edition, not only in the cloud.

## Decision

- **Source:** the open-source `holidays` library (MIT), which encodes each country's holiday laws and
  decrees, including moved holidays. `scripts/generate-calendars.py` (`pnpm calendars:generate`, Python and
  the library version pinned via uv) writes each pack's `calendars/<id>.yaml` with the library credited as
  the source. Paraguay uses the `public` category (banks close); the US uses federal holidays. The README
  credits the project.
- **Storage:** the YAML is each release's source of truth. The seed loads it into the shared tables
  `holiday_calendars` and `holidays`, which the app and scheduled jobs read. Core receives calendars as
  data and never reads files or the database.
- **Updates never overwrite history:** the seed inserts new dates, updates changed labels, marks dates that
  left the pack as removed (never deleted), and increases a `revision` on every change so dependent
  schedules know to recompute.
- **Urgent decrees between releases:** `pnpm holidays:add` lets an instance operator add an official
  holiday with its source URL. It's idempotent, and a later release containing the same date takes it over.
- **Keeping data current (all open source):**
  1. A monthly GitHub Action in the public repo uses the latest `holidays` release, regenerates the
     calendars and opens a pull request for review.
  2. Each Tego release ships the merged data.
  3. Self-hosted instances get it on their next update: the `migrate` container re-seeds on every start.
  4. The cloud runs the same release and the same operator command; its only advantage is that our team
     watches for decrees.
- Dates after next year follow each country's default rules and are flagged `todo_verify`.

## Consequences

- Correct calendars are part of the free edition, with no outbound calls from self-hosted instances.
- Maintainers review one pull request a month.
- Removing the calendars from the compiled catalog keeps one runtime source: the database.

## Alternatives considered

- **Calendars compiled into the app only.** An urgent decree would need a release.
- **Self-hosted instances downloading data updates automatically.** It's convenient, but it contradicts
  "works offline except optional providers" and needs signed data bundles. Kept in the backlog as an
  opt-in idea.
- **Holiday websites without an open license.** They can't be redistributed.
