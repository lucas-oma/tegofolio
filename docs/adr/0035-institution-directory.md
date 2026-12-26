# ADR-0035: Searching a country's official list of institutions

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

Paraguay's institutions are listed in its pack and stored in the database. The United States has more than 4,000 banks, so
its pack had none and people typed them. In the public calculator (ADR-0034) that's risky: the same bank spelled two ways
counts as two, with two caps, and shows more coverage than there is.

## Decision

- A pack can have an `institution-directory.json`: name, place and type, in the order to suggest, with its source and the
  date it was read. The United States' comes from the FDIC's public list of institutions that are open and insured, largest
  first. `pnpm packs:refresh-us-banks` rewrites it. Classes the FDIC documents as not insured are left out.
- **The directory only fills in a form.** Choosing an entry writes its name, with the place, and its type, as if the person
  had typed them. Nothing is added to the database until a household saves an institution, which is then its own, as before.
- **The search runs on the person's device.** The list (about 60 KB compressed) is downloaded only when the country is
  chosen, and is part of the app, so it works without contacting the FDIC.
- Any other name can still be typed.

## Consequences

- No migration, and coverage calculations don't read thousands of rows they don't need.
- A US bank isn't a shared record, so Tego can't mark its failure for everyone; each household marks it, as before.
- A bank that's renamed or merged keeps its old name in households that already saved it.
- The list ages. It has to be refreshed from time to time, and typing another name covers the gap.
- Credit unions and brokers aren't included. Credit unions have another insurer, whose rules the pack doesn't have yet.

## Alternatives considered

- **Storing every bank in the database.** They'd be shared records, but every list and calculation that reads institutions
  would have to change to skip thousands of them.
- **Asking the FDIC while typing.** Always up to date, but it sends what people type to a third party and doesn't work
  offline.
