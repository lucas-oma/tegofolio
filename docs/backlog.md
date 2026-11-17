# Backlog

Open decisions and deferred items. Move an item to an ADR (`docs/adr/`) or an issue when we pick it up.

## Open decisions

### CLA (Contributor License Agreement)

- **Context:** Outside contributors keep the copyright on the code they send. Without a CLA, we only get
  AGPL rights to it, which blocks private cloud modules and commercial licenses for any code they wrote.
- **To decide:**
  - Do we accept outside code contributions (e.g. community jurisdiction packs)? Or do we accept only
    issues and data (rules + sources) and write the code ourselves?
  - If we accept code: who receives the rights, the owner personally (with a clause allowing transfer to
    a future company) or a company?
- **If yes:** base `CLA.md` on the Apache Individual CLA, install CLA Assistant on the repo, and have a
  lawyer review `CLA.md` and `TRADEMARKS.md` before merging the first outside PR.
- **If no:** state in `CONTRIBUTING.md` that we accept issues and data, not code. No CLA needed.

## Later

- **Returns across currencies (ADR-0023):** backfill official rates for past flow dates (Frankfurter has
  BCP history back to 2001), then show one portfolio XIRR/TWR in the base currency, including FX effects.

- **Rollovers in the UI** (engine done in step 1.3, ADR-0019): **scheduled for step 1.7**, with the
  maturity ladder. A "Renovar" action on a matured deposit creates the renewed position
  (`rollover_of_position_id`) from the receipt's new rate and maturity, reinvesting the final interest or
  not; returns continue across the chain.

- **Opt-in automatic data updates for self-hosted instances (ADR-0018):** download signed data bundles
  (holidays, packs) between releases. Off by default (privacy-first, works offline); needs a signing scheme.

- **Notify households of official institution status changes (Phase 2, ADR-0016 rule 2):** when an
  official event (operator or feed) marks an institution as intervened, in resolution, merged…, notify
  every household holding a position there (in-app, plus email if configured). Explain the impact on their
  accounts and the next steps, and say whether it confirms or differs from their own marking. Delivered
  once per household and event. If an official event is retracted, send a correction to the same
  households.

- **BCP exchange-rate source (Phase 1.5; researched 2026-11-16):**
  - **No public API.** The BCP publishes reference rates only as server-rendered HTML pages, plus PDF
    sheets per day.
  - **Daily page** `https://www.bcp.gov.py/webapps/web/cotizacion/monedas` (date chosen by form POST): one
    table "Planilla de cotizaciones al <fecha>", one row per currency with `ME/USD` and `₲/ME`
    (e.g. USD ₲6.215,89 on 2026-11-13), about 30 currencies.
  - **Historical page** `…/cotizacion/monedas-historica?anho=<year>&moneda=USD`: a year grid (rows = day,
    columns = month) of the USD reference rate, with `ND` for days without a rate. It's good for
    backfills. It shows ₲6.060,86 on 2026-11-03, matching the "₲6,060" the FGD used for ueno bank.
  - **Method (BCP):** the weighted average of interbank spot trades from 8:30 to 13:00 on each business
    day. Published figures may be revised when banks correct their reports.
  - **Access risk:** the site is behind Cloudflare bot protection. `robots.txt` returned a JavaScript
    challenge, while the rate pages loaded normally. Automated requests from cloud IPs may be challenged,
    and **we never bypass a challenge**: the provider returns `unavailable` instead.
  - **MVP decision (2026-11-16): use the Frankfurter API with `providers=BCP`** instead of reading the BCP
    site ourselves. It's open source (MIT) and self-hostable, has a JSON API, and its BCP provider returns
    the BCP's own figures exactly (checked: ₲6.060,86 on 2026-11-03, ₲6.215,89 on 2026-11-13, and the
    2026-11-02…06 range all match the BCP tables). It has history back to 2001 and date ranges for
    backfills. For a date without a publication it returns the previous business day **and reports that
    date**, which is exactly our rule.
  - **Rules for the provider** (`frankfurter_bcp`):
    - **Always pass `providers=BCP`.** Without it, Frankfurter returns a blended, rounded rate that differs
      from the BCP's (₲6.001 vs ₲6.060,86 on 2026-11-03), which would give wrong coverage numbers.
    - Store the date Frankfurter reports, not the date requested, and record the source as "BCP via
      Frankfurter".
    - Rates arrive as JSON numbers: convert at the boundary with the number's shortest decimal form (two
      decimals for PYG) and never compute with floats.
    - Requests carry only currency codes and dates, never user data.
    - No warranty or SLA: if it's unavailable, keep the last rate, flag it as stale in the UI, alert the
      operator, and allow manual entry.
  - **Built in step 1.5 (ADR-0022):** the daily `fx` job with `frankfurter_bcp` for USD, EUR, BRL and ARS.
  - **Still built in Phase 1:** manual rates and overrides, the stale-rate nudge, and the official
    resolution rate stored on bank-failure events.
  - **Later options:** run our own Frankfurter instance (its Docker image) for the cloud edition, or read
    the BCP directly if Frankfurter's BCP source stops.
  - **Ask the BCP** (owner): request an official data feed or permission for automated daily reads
    (info@bcp.gov.py). That would remove the bot-protection risk.

- **Golden tests (Phase 2) must follow the confirmed PY rules,** not the original brief: accrued interest
  up to the resolution date **is covered** (subject to the cap and netting), and **all payouts are in
  guaraníes**, converting USD at the BCP rate of the resolution date (ueno bank: ₲6,060 on 2026-11-03).
  Source: FGD director, Agenda Legal, 6 Nov 2026 (still awaiting an official publication).
- **Tradable CDAs (Phase 1 model, Phase 2 payouts):** CDAs can be sold on the secondary market, and the
  FGD pays the current holder, so payouts for traded CDAs may be delayed while holders are verified. The
  instrument model should record whether a CDA was bought on the secondary market (and from when it's
  held), and the failure simulator should show a possible delay for those.

- **Cloud deploy (was Phase 0 step 9; moved 2026-11-16):** do it during Phase 2, right before the public
  coverage calculator, so it's online for launch and platform issues surface early. Needs: a Supabase
  project (São Paulo, Postgres only), a Vercel project from the repo (root `apps/web`), environment
  variables per `.env.example`, and decisions on custom domain and preview environments.

- **User-defined coverages (Phase 2, ADR-0007):** households define their own coverage with the scheme
  rule format, assign it to accounts or institutions, and see it separately from official coverage.
- **Co-insurance in the coverage engine (Phase 2):** the format supports it (ADR-0007); implement both
  `applies_to` variants with golden tests.

- **Add-on / plugin system ADR (Phase 4+):** add-ons that run inside Tego must be AGPL. Our own private
  cloud modules are fine only because we own all the copyright (see CLA). Decide how add-ons are isolated
  (separate process or WASM) if we ever allow untrusted ones.
- **Toolchain upgrades (ADR-0002):** TypeScript 7 once typescript-eslint supports it; ESLint 10 once
  `eslint-plugin-react` supports it; pnpm 12 once corepack can launch its native binary.
