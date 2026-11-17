# ADR-0022: Official exchange rates

- **Status:** accepted
- **Date:** 2026-11-17

## Context

Net worth and, later, deposit-insurance coverage convert foreign-currency balances into the local currency.
Coverage must use the official reference rate (in Paraguay, the BCP's), not a market average. Households
could type rates themselves, but most won't do it daily. The backlog's research chose the open-source
Frankfurter API with `providers=BCP`, which returns the BCP's own figures.

## Decision

- **Packs declare their official rates** in `pack.yaml` under `official_fx`:
  - the provider implementation (`frankfurter`);
  - a provider id recorded as each rate's `source` (`frankfurter_bcp`);
  - the upstream publisher (`BCP`);
  - the base currencies converted into the pack currency;
  - a `source` reference.

  Labels for provider ids live in the pack's messages ("BCP vía Frankfurter"). PY declares USD, EUR,
  BRL and ARS.

- **`@tego/providers` has a generic Frankfurter `FxProvider`.** It sends only currency codes and a date,
  always restricts to the upstream, converts JSON numbers through their shortest decimal form, and keeps
  **the date the response reports** (for a day without a publication, the previous one). Malformed rows,
  unexpected pairs and dates after the one requested are rejected.
- **The daily `fx` job** fetches each enabled pack's official rates for `asOf` and saves them as shared rows
  (`origin = provider`, no tenant):
  - one row per source, pair and reported date;
  - re-running changes nothing, and a corrected publication updates the stored rate;
  - a failure keeps the last stored rate, which the UI flags as stale after 7 days.
- **Which rate wins:** the latest date. On the same date, a household's manual rate wins over the official
  one (ADR-0016).
- **Self-hosting:** `FX_PROVIDER=frankfurter|off` (default `frankfurter`) and `FRANKFURTER_URL` (to use your
  own instance). With `off`, nothing leaves the server.
- **Browser tests** run against their own database (`<name>_e2e`), recreated per run, with `FX_PROVIDER=off`,
  so results never depend on development data or the network.

## Consequences

- Households with foreign-currency balances see a converted total without typing rates.
- A new country gets official rates by declaring its publisher in its pack, if Frankfurter carries it.
  Otherwise a new provider implementation is added behind the same interface.
- The public Frankfurter service has no SLA. The cloud edition may run its own instance later.

## Alternatives considered

- **Reading the BCP site directly.** It blocks automated access, and every country would need a scraper.
- **Frankfurter's blended default rate.** It differs from the official rate (₲6.001 vs ₲6.060,86 on
  2026-11-03), which would give wrong coverage numbers.
- **Manual rates only.** That's accurate when entered, but stale for most households.
