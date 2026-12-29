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

It also tracks savings, bonds, stocks, funds, crypto, real estate, valuables, cash and debts, in several currencies, and
helps you plan: projected net worth, goals and retirement.

> **Status:** early development. The planned features are built, and we're preparing the first public release. Not ready for
> use yet.

## Principles

- **Global core, local packs.** The engine knows nothing about any one country. Country rules
  (deposit-insurance schemes, institutions, local product names, holidays, FX sources) live in
  jurisdiction packs, as data with sources. See
  [supported countries](#supported-countries).
- **Correct money math.** Decimal arithmetic only, ISO 4217 minor units, and reproducible point-in-time
  valuations.
- **Private by default.** Self-hostable, no third-party analytics, and downloads of your data: CSV files or a full copy.

## Supported countries

You can track money held anywhere, in any currency. What depends on the country is the official data:

| Country       | Deposit insurance rules | Institutions listed     | Inflation | Official exchange rates |
| ------------- | ----------------------- | ----------------------- | --------- | ----------------------- |
| Paraguay      | Yes                     | Supervised institutions | Yes       | Yes                     |
| United States | Yes                     | Insured banks           | Yes       | Not yet                 |
| Other         | Not yet                 | You type them           | Not yet   | You type them           |

Some legal figures still have to be confirmed by a person. They're marked in the app and listed in
[`docs/verification.md`](docs/verification.md). To add a country, see
[`docs/adding-a-jurisdiction.md`](docs/adding-a-jurisdiction.md): it's data, not code.

The app is in English and Spanish, and follows the browser's language.

## Quickstart (self-host)

Requirements: Docker with Compose.

```sh
git clone https://github.com/lucas-oma/tegofolio.git && cd tegofolio
cp docker/.env.example docker/.env
# Edit docker/.env: replace POSTGRES_PASSWORD, BETTER_AUTH_SECRET and CRON_SECRET
# (generate each with: openssl rand -hex 32)
# Also set DEFAULT_BASE_CURRENCY and BUSINESS_TIME_ZONE if you don't want US dollars and UTC
docker compose -f docker/docker-compose.yml up -d --build --wait
```

Open http://localhost:3000 and create your account; your household is created automatically. The stack
runs the app, Postgres, a one-shot migration and data-pack loader, and a small scheduler for daily jobs.
Data lives in the `tego-postgres-data` volume. To update: pull, then run the same `up` command again
(migrations run automatically).

Prices of shares, funds and crypto are typed by hand. To look them up once a day instead, get your own
[Alpha Vantage](https://www.alphavantage.co/support/#api-key) key and set `PRICE_PROVIDER=alpha_vantage` and
`ALPHA_VANTAGE_API_KEY` in `docker/.env`. The free key is for personal, non-commercial use by an individual
([terms](https://www.alphavantage.co/terms_of_service/)).

For production, put it behind HTTPS and set `APP_URL=https://your-domain` in `docker/.env`.

## Development

Requirements: Node 26 LTS (`.nvmrc`; ≥ 22.13 works), pnpm 11 (`corepack enable` on Node ≤ 24, or
`npm install -g pnpm@11`), Docker.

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
pnpm --filter @tego/web build && pnpm --filter @tego/web test:e2e   # browser tests
```

More reading:

- [`docs/how-it-works.md`](docs/how-it-works.md): how Tego works, for people who use it
  ([en español](docs/how-it-works.es.md))
- [`CONTRIBUTING.md`](CONTRIBUTING.md): what we accept, engineering practices and naming conventions
- [`AGENTS.md`](AGENTS.md): instructions for AI coding agents
- [`docs/design-system.md`](docs/design-system.md): visual language and design tokens
- [`docs/adding-a-jurisdiction.md`](docs/adding-a-jurisdiction.md): how to add a country
- [`docs/verification.md`](docs/verification.md): regulatory values still to be confirmed
- [`docs/adr/`](docs/adr/): architecture decision records

## Contributing

Problem reports, ideas, and corrections to a country's rules or data (with an official source) are welcome as
[issues](https://github.com/lucas-oma/tegofolio/issues/new/choose). **We can't merge outside pull requests yet:** our
contributor agreement ([`CLA.md`](CLA.md)) is waiting for a lawyer's review. See [`CONTRIBUTING.md`](CONTRIBUTING.md).

Found a security problem? Report it in private: [`SECURITY.md`](SECURITY.md).

## Credits and data sources

Tego builds on open data and open-source work. Thank you to:

- **[holidays](https://github.com/vacanza/holidays)** (MIT): the public-holiday calendars in the
  jurisdiction packs are generated from it (`pnpm calendars:generate`).
- **[Frankfurter](https://frankfurter.dev)** (MIT): exchange rates, including the Banco Central del
  Paraguay's reference rates.
- **ISO 4217 List One**, published by SIX on behalf of ISO: currency minor units.
- **Banco Central del Paraguay and its Superintendencia de Bancos**: the official list of supervised
  institutions and the deposit-guarantee rules (Ley 2334/03).
- **Fonts** ([Fontsource](https://fontsource.org), SIL Open Font License): Inter, Noto Serif Display and
  IBM Plex Mono.

## License

[AGPL-3.0](LICENSE), except Paraguay's consumer prices (`packages/jurisdictions/py/price-index.json`). Those figures are the
International Monetary Fund's, and commercial use needs its permission
([terms](https://www.imf.org/en/About/copyright-and-terms)). "Tego" is a trademark; see [`TRADEMARKS.md`](TRADEMARKS.md).
