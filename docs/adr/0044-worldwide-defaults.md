# ADR-0044: Worldwide defaults

- **Status:** accepted (owner, 2026-12-28)
- **Date:** 2026-12-28

## Context

Tego was built with Paraguay as its launch market, so a new installation started in Spanish, in guaraníes and on Asunción's
time. It's about to be published as open source for people anywhere (ADR-0043). Changing addresses later would break links.

## Decision

- **English is the default language,** without a prefix. Spanish lives under `/es/…`. The browser's language still decides on the
  first visit, and the choice is remembered. Old `/en/…` addresses redirect.
- **New installations start in US dollars and UTC.** `DEFAULT_BASE_CURRENCY` and `BUSINESS_TIME_ZONE` change them.
- **The README lists the supported countries** and what each has, instead of presenting one as the main one.
- Nothing changes in the packs, their rules or the calculations.

## Consequences

- An installation that relied on the old defaults has to set `DEFAULT_BASE_CURRENCY=PYG` and
  `BUSINESS_TIME_ZONE=America/Asuncion`, or its totals change currency.
- Browser tests set guaraníes and Asunción themselves, and run in both languages as before.
- **Known limit: the main currency and the time zone belong to the installation, not to each household.** That's fine for a
  family's own server, but not for a shared one with people from several countries. It has to be solved before opening to
  everyone (ADR-0043, step O3).
- **Known limit: rates aren't combined.** With dollars as the main currency, euros need a euro-dollar rate; having euro-guaraní
  and dollar-guaraní isn't enough.

## Alternatives considered

- **A prefix for every language.** Symmetric, but every address gets longer for no gain.
- **Choosing the currency from the visitor's language or location.** A guess that would be wrong for many people, such as someone
  who speaks Spanish and saves in dollars.
