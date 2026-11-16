# Tego

**The portfolio tracker that knows what happens when your bank fails.**

Tego is an open-source, self-hostable portfolio and net-worth tracker. Its focus is fixed income and bank
deposits:

- **Instruments are defined by their terms, not by a ticker.** Tego generates the coupon and maturity
  schedule and reconciles it against the payments you actually receive.
- **It shows how much deposit insurance covers.** For each institution, Tego shows how much of your money
  is covered and how much isn't, under that country's rules.
- **It records bank failures.** When an institution fails, Tego records what actually happens (a transfer
  to another bank, payouts in tranches, a claim in liquidation), so your net worth stays honest.

It also tracks stocks, ETFs, funds, crypto, real estate, valuables, and liabilities across any number of
countries and currencies.

> **Status:** early development (Phase 0, foundations). Not ready for use yet.

## Principles

- **Global core, local packs.** The engine knows nothing about any one country. Country rules
  (deposit-insurance schemes, institutions, local product names, holidays, FX sources) live in
  jurisdiction packs, as data with sources. Paraguay is the first pack, with the United States alongside.
- **Correct money math.** Decimal arithmetic only, ISO 4217 minor units, and reproducible point-in-time
  valuations.
- **Private by default.** Self-hostable, no third-party analytics, all data exportable.

## Quickstart (self-host)

Coming with the Phase 0 Docker setup (`docker compose up`).

## Development

Requirements: Node 26 LTS (`.nvmrc`; ≥ 22.13 works), pnpm via corepack (`corepack enable`), Docker.

```sh
pnpm install
cp .env.example .env
pnpm db:up          # local Postgres 18
pnpm db:migrate     # apply migrations
pnpm db:seed        # load jurisdiction packs into reference tables
pnpm test           # unit tests
pnpm test:int       # integration tests (start their own Postgres via Docker)
pnpm lint && pnpm typecheck
pnpm packs:validate # validate jurisdiction packs
```

More reading:

- [`CONTRIBUTING.md`](CONTRIBUTING.md): engineering practices and naming conventions
- [`AGENTS.md`](AGENTS.md): instructions for AI coding agents
- [`docs/design-system.md`](docs/design-system.md): visual language and design tokens
- [`docs/adding-a-jurisdiction.md`](docs/adding-a-jurisdiction.md): how to add a country
- [`docs/verification.md`](docs/verification.md): regulatory values still to be confirmed
- [`docs/adr/`](docs/adr/): architecture decision records

## License

[AGPL-3.0](LICENSE). "Tego" is a trademark; see [`TRADEMARKS.md`](TRADEMARKS.md).
