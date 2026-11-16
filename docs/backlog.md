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
