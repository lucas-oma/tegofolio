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

### Account `holdings` tracking mode: timing

- The brief plans it for Phase 3. Proposal: move it to Phase 1–2, since many launch users only want to
  enter "balance X at institution Y" and see their coverage. Either way, the Phase 0 valuation ADR should
  include `tracking_mode` and a holdings-snapshot table in the data model.

## Later

- **User-defined coverages (Phase 2, ADR-0007):** households define their own coverage with the scheme
  rule format, assign it to accounts or institutions, and see it separately from official coverage.
- **Co-insurance in the coverage engine (Phase 2):** the format supports it (ADR-0007); implement both
  `applies_to` variants with golden tests.

- **Add-on / plugin system ADR (Phase 4+):** add-ons that run inside Tego must be AGPL. Our own private
  cloud modules are fine only because we own all the copyright (see CLA). Decide how add-ons are isolated
  (separate process or WASM) if we ever allow untrusted ones.
- **Toolchain upgrades (ADR-0002):** TypeScript 7 once typescript-eslint supports it; ESLint 10 once
  `eslint-plugin-react` supports it; pnpm 12 once corepack can launch its native binary.
