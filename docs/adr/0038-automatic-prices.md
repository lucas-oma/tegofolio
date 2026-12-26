# ADR-0038: Automatic prices

- **Status:** accepted (owner, 2026-12-26; the migration is shown to the owner before it is applied)
- **Date:** 2026-12-26

## Context

Step 3.2 values shares, funds and coins with prices typed by hand. ADR-0037 §3 allows automatic ones if they're optional,
off by default, and the source's official terms are read first. They were read on 2026-12-26:

- **Alpha Vantage** ([terms](https://www.alphavantage.co/terms_of_service/),
  [documentation](https://www.alphavantage.co/documentation/)): free "for personal, non-commercial use", for activities
  "private and individual in nature". The terms say nothing about storing prices or naming the source. 25 requests a day.
  Commercial use needs a written agreement.
- The other sources reviewed don't fit. Depending on the source, the free plan forbids keeping prices, forbids showing
  them to anyone else (family included), requires deleting them when the plan ends, or asks for stored data to be
  refreshed every day.

No source with prices for Paraguay's exchange or funds was found (ADR-0037 §3).

## Decision

1. **One source, Alpha Vantage, for shares, ETFs, funds and crypto.** It sits behind `MarketDataProvider`, so another can
   be added.
2. **Off by default.** Whoever runs Tego sets `PRICE_PROVIDER=alpha_vantage` and `ALPHA_VANTAGE_API_KEY`, their own free
   key. The setup guide says the free key is for private use by an individual, and links the terms. The paid version
   keeps it off until there's a written agreement.
3. **Chosen per product.** The person searches by name or symbol, sees the exchange and currency of each result, and picks
   one. They can go back to typing prices at any time.
4. **The currency must match.** The daily response doesn't say its currency, so it's taken from the search result when the
   person picks it. Some exchanges quote in hundredths (London in pence): those are refused, with the reason, because
   reading them as pounds would show 100 times the value.
5. **A daily job, `prices`,** makes one request per symbol, for all households together, starting with the symbols that
   have waited longest. It stops at the daily limit (`PRICE_DAILY_REQUESTS`, 25 by
   default) and leaves some requests for searches. A symbol is asked for once a day, even if it had no prices. Each answer has the latest 100
   days, so missed days fill in by themselves, and more than 25 products take turns.
6. **Only finished days are stored.** The current day is left out, since its price can still change.
7. **A typed price wins** over an automatic one on the same date. A failure keeps the last price, with its date.
8. **A price that at least doubles or halves between two days asks about a split.** Prices come unadjusted, so an
   unrecorded split would show a false gain or loss. Tego asks and never records it by itself.
9. **Privacy.** The source gets the key, the server's address, and the symbols or words searched. Never who holds them or
   how many. The key travels in the address, as the source requires, so addresses are never logged.

### Database change (shown to the owner before it's applied)

`instruments.price_source`, optional: which source its symbol belongs to. Empty means typed prices. The `prices` table
already holds shared rows by source and symbol.

`instruments.price_checked_on`, optional: the last day its price was asked for. Without it, a symbol that never has
prices would be asked for first every day.

### As built (2026-12-26)

- **Coins have their own source name,** `alpha_vantage_crypto`. A fund and a coin can share a symbol (BTC is both), and
  their shared prices would overwrite each other.
- **Shares and funds are searched; a coin is chosen by its code,** as its prices are asked for directly.
- **Choosing a symbol asks for its prices at once,** so one without prices is never followed. It uses one request.
- **A fifth of the daily limit, up to five requests, is left for searches.** Searches aren't counted: if they use more, the
  source refuses and the job stops after two refusals in a row. A symbol asked for counts even if it failed, and goes to
  the back of the queue.
- **Tried with a real key:** shares, ETFs and mutual funds answer with 100 days; coins with their whole history (over
  6,000 days). It's saved once, when the coin is chosen, and the job then saves the latest 100 days. Only prices from
  100 days before the product was held are read.
- **Going back to typed prices keeps the latest one,** saved as typed. Earlier automatic ones stop showing.
- **The split question** appears for 30 days, never for coins, and goes away when a split is recorded within 7 days of the
  jump.

## Consequences

- Shares, ETFs and crypto can update themselves at no cost. Paraguayan funds and shares are still typed.
- With more than about 20 products, some prices are a few days old. Their date is always shown.
- The terms can change. The date they were read is noted here, and they're read again before the paid version.
- Not confirmed, because it needs a key: which funds have daily prices, and whether the free key's limit is also per
  minute. The job waits between requests, and a product without prices says so.

### For the paid version

Compare before launch, with the answer in writing: may customers see the prices, may Tego store them, and what happens to
them if the plan ends? Noted on 2026-12-26:

- **Twelve Data:** business plans from $149 a month that include showing data to customers. Markets outside the United
  States need extra approval, and stored data is deleted when the plan ends.
- **Marketstack:** paid plans from $9.99 a month, with commercial use. Whether customers may see the prices isn't stated.
- **Alpha Vantage:** by written agreement, with no public price.

## Alternatives considered

- **A second source for crypto.** Its coverage is wider, but its terms ask for stored prices to be refreshed daily and
  deleted when the key ends, which doesn't suit a history. The chosen source already has the main coins.
- **Unofficial sources without a key.** They have no terms that allow this use and can stop working without notice.
- **A key per household.** It fits an installation shared by several households better, but means storing secrets. It can
  be added later.
- **Only typed prices.** It remains the default.
