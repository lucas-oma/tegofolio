# ADR-0037: Investments, property and a fuller dashboard (Phase 3 design)

- **Status:** accepted (owner, 2026-12-26; each migration is shown to the owner before it is applied)
- **Date:** 2026-12-26

## Context

Tego handles deposits, bonds, debts and coverage. It can't yet say what 10 shares are worth, hold a house, or show how
net worth changed. Phase 3 adds that.

What the code has today:

- Core knows the types `stock`, `etf`, `crypto`, `real_estate` and `valuable`, but no form offers them. Funds are
  entered as a balance.
- `activities` and `holdings_snapshots` have a `quantity`, but nothing enters or uses it. There's no table for prices.
- `accounts.tracking_mode` is always `holdings`. In practice history is kept **per product**: a deposit with terms has
  payments and returns, a savings account next to it only has balances.
- Returns are per currency, because past exchange rates aren't stored (ADR-0023).
- `MarketDataProvider` and `ValuationProvider` are interfaces with no implementation.
- API keys have a table and the auth plugin, but the public API doesn't accept them.

## Decision

### 1. Property and valuables: a value on a date

A house, a car or a watch is a product whose value the person enters, with its date, like a balance today. It needs no
institution and never counts for coverage. A mortgage stays a debt. Automatic valuations stay out until there's a source
to connect; the interface already exists.

As built in step 3.1:

- Each one is a position in an account of its own, so it can have its own owners. Account lists leave that account out,
  and nothing else can be added to it.
- It counts in net worth, never as money outside institutions.
- Its sale can be recorded since step 3.4 (§4). Deleting it removes it from every date.

### 2. Shares, ETFs, funds and crypto: quantity × price

- **Quantity** comes from what the person records, in one of two ways, chosen **per product**:
  - _Only how many I have:_ a quantity on a date. Quick, but without gains or returns.
  - _Every purchase and sale:_ `buy`, `sell`, `dividend`, `fee` and `split`. It gives gains and returns.

  Going from the first to the second starts from the last quantity, with its cost if the person knows it.

- **`tracking_mode` on accounts stops being used**, since the choice is per product. The column stays.
- **`split` is a new activity type.** It holds the ratio (2 for 2-for-1, 0.1 for 1-for-10) and no money.
- **A sale can't exceed what's held on its date**, and a correction can't leave a later sale without enough units.
- **Buying and selling don't change a cash balance by themselves.** The person can say which product the money came from
  or went to, as with payouts today.
- **Gains use the average cost**, fees included. It's shown as information, not as a tax calculation. The ledger keeps
  every purchase, so another method can be added without entering anything again.
- Funds already entered as a balance keep working.

As built in step 3.2:

- Something held in units has `valuation_mode = market_price`, whether its price is typed or automatic. A balance keeps
  `manual_price`.
- The units someone starts with are a snapshot: a quantity on a date, and what they cost if it's known. Entries can't be
  dated before it. The quantity can be typed again only while there are no entries.
- Without the cost there's a value but no gain. Without a price there's neither.
- Undoing an entry is a reversal. It's refused if a later sale needs its units, or if the money it brought in was spent.
- Money linked to a product changes that product's balance from that day on, up to the next balance the person typed.
  Payouts use the same code, so payments recorded out of order now all count.
- A price older than 30 days is marked as old.
- The field for `country_code` came with the chart that uses it (step 3.5, §5).

### 3. Prices

- **A price typed by the person always works**, for any product and date, and wins over an automatic one on that date.
- **Value uses the last price on or before the date**, always shown with its date and source. An old price is marked. A
  missing price makes the value unknown, never zero.
- **Automatic prices are optional and off by default.** Free sources limit daily requests, and some forbid commercial
  use or require attribution. So whoever runs Tego chooses a source and uses their own key. Before a source is built,
  its official terms are read and noted in its step; for a paid version they need a separate review.
- **No public price source was found for Paraguay's exchange or funds**, so those prices are typed.
- **Privacy:** a daily job asks for the symbols of the whole installation together. Nothing says who holds them or how
  many, but the source does see which symbols are used. The settings page says so.
- Prices are stored without split adjustment, because splits are recorded in the ledger. A source that only gives
  adjusted prices isn't used for past dates.

### 4. Net worth and returns over time

- **Past official exchange rates are fetched once per currency**, from the source already used (ADR-0022), only as far
  back as the household's data goes.
- Returns can then be shown **in the household's currency**, exchange-rate effect included, next to the ones per
  currency.
- **Net worth over time is calculated on read**, at month ends, with the same function as today. Months with missing data
  say what's missing. Stored snapshots are added only if measurements show it's slow (as ADR-0027 §2 does for coverage).
- A person can enter or replace an exchange rate for a date.

As built in step 3.4:

- The first fetch goes back to January 1st of the first year anyone held the currency. Later ones continue from the last
  day stored.
- Net worth over time covers one or five years, at month ends plus today. It takes about 10 ms per month, so nothing is
  stored. A month without an exchange rate has no total. A rate more than 31 days older than its month is used and noted.
- Returns in the household's currency convert each payment at its own day's rate, or the last one up to 31 days before.
  If one is missing, they aren't shown, because an old rate would become a gain or loss that never happened.
- A rate typed for a date counts until the next stored one, typed or official.
- Selling a property or valuable is a `sell` entry of one unit, and the position closes that day. Its earlier values stay.
  Undoing it is a reversal, refused if the money it brought in was already spent.

### 5. Dashboard

- **How it's divided:** by type, currency, country, institution and coverage. Country is the institution's or issuer's;
  for a share, ETF or fund the person can choose it. Otherwise it's "not classified".
- **Income:** interest, coupons and dividends received, by month and year, plus the payments expected. Future dividends
  aren't guessed.
- **What contributed most** to the return, by account, type and product.
- **Risk:** volatility and largest fall, only with enough price history. The Sharpe ratio also needs a risk-free rate,
  which the person enters. Each term has its explanation.
- **Comparisons:** with inflation, from pack data with its source, or with any product that has prices in Tego, such as
  an index ETF. Index figures themselves usually need a licence, so none is bundled. Average local deposit rates wait
  for a source.

As built in step 3.5:

- Two pages, linked from home: `/breakdown` and `/income`. No database change.
- Parts are of what's **owned**; debts are shown apart, and owned minus debts is net worth. Every division uses the same
  values and exchange rates as net worth, also after a failure.
- By institution means whoever owes the money, or keeps it when nobody does. By country, a share or fund at a broker isn't
  counted under the broker's country. Property and valuables can have a country too.
- By coverage, each product is split in the proportions of its evaluation. What can't be worked out has its own part.
- Income is shown per currency, never added up, after tax withheld, and only the household's part. Overdue payments stay
  in the calendar. Interest on accounts tracked only by their balance isn't known, and the page says so.

As built in step 3.6:

- One page, `/performance`, for 12 months, this year, or from the start. No database change.
- **What earned the most** covers deposits entered with their terms and everything held in units, also what was sold or
  paid back. Gains are in the household's currency at each day's rate, and only the household's part. What can't be
  worked out is named, never estimated. Property, and products with only a balance, aren't included.
- **Comparisons** move the same money on the same dates into the index: consumer prices of each currency, or one of the
  household's own products since it was held. Yearly rates show only with a year or more.
- **Consumer prices** are an optional file of a pack, `price-index.json`, with its publisher and source. The `us` pack has
  the official figures, in the public domain; `pnpm packs:refresh-us-prices` updates them each month. A figure more than
  three months old isn't used. A currency without figures is named as missing.
- The `py` pack uses the International Monetary Fund's copy of the official figures (`pnpm packs:refresh-py-prices`),
  because the central bank's site blocks automated downloads. It must be credited, and **commercial use needs its
  permission** ([terms](https://www.imf.org/en/About/copyright-and-terms)). The file says so. Before a paid service,
  get that permission or replace the figures with the central bank's own.
- **Risk** counts dividends as reinvested and corrects splits, from the day something was held. It needs 60 prices over
  about three months without gaps longer than ten days. The Sharpe ratio also needs a year. Its rate is in the page's
  address and isn't stored.

### 6. Files and API

- **Import any CSV:** the person says which column is which, checks a preview, and can save that choice as a template.
  Duplicates are skipped, as in ADR-0025.
- **API keys:** created and revoked by the person, shown once, limited to one household. **Read-only by default**;
  permission to write is a separate choice. Requests are limited per key.
- **Full copy in JSON:** export everything and load it as a **new** household. It never merges into an existing one.

### 7. Coverage and failures

- Shares, ETFs and funds at a broker already have rules in the `us` pack (custody protection). From now on they get a
  value, so they reach the evaluator. A fall in price is never "covered".
- Where a scheme's data doesn't mention a type, it counts as not covered (ADR-0027 §1).
- They belong to the holder, so they keep their value if the institution fails.

### 8. Database changes

| Step | Change                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------- |
| 3.2  | `activities.type` accepts `split`; a check on its ratio                                                  |
| 3.2  | `instruments.symbol` and `instruments.country_code` (both optional)                                      |
| 3.2  | `prices`: shared rows (source and symbol) or a household's own (instrument), date, price, currency       |
| 3.2  | `holdings_snapshots.principal_amount` becomes optional when there are units: their cost may not be known |
| 3.3  | `instruments.price_source` (optional): which source its symbol belongs to                                |
| 3.7  | `import_templates` (`tenant_id`, name, columns)                                                          |
| 3.8  | Only if needed to limit a key to one household; the final columns are decided in that step               |

Shared and household prices follow the rule for exchange rates (ADR-0016 rule 1). No existing row changes meaning.

### 9. Build order

| Step | Delivers                                                                                        |
| ---- | ----------------------------------------------------------------------------------------------- |
| 3.1  | Property and valuables                                                                          |
| 3.2  | Shares, ETFs, funds and crypto with typed prices: purchases, sales, dividends, splits and gains |
| 3.3  | Automatic prices, optional                                                                      |
| 3.4  | Past exchange rates, returns in the household's currency, net worth over time                   |
| 3.5  | Dashboard: how it's divided, and income                                                         |
| 3.6  | What contributed most, risk and comparisons                                                     |
| 3.7  | Import any CSV, with templates                                                                  |
| 3.8  | API keys, writing through the API, full copy in JSON                                            |
| 3.9  | The guide and `/docs` updated, in both languages. The phase isn't finished without it           |

Each step is useful on its own. Steps 3.3 and 3.8 get a short design note first: one depends on someone else's terms, the
other on security.

### 10. Tests, written first

- Average cost: buy 10 at 100, buy 10 at 120, sell 5 at 130 → average cost 110, gain on the sale 100, 15 units left
  costing 1,650.
- A 2-for-1 split doubles the units, halves the average cost and changes neither total cost nor value.
- A sale larger than the holding is refused, including after a correction.
- An asset without a price makes net worth say what's missing.
- Properties, with random inputs: units never go negative; cost of what's sold plus cost of what's left equals what was
  paid; the parts of every division add up to net worth.
- Another household never sees typed prices, templates or keys.

## Consequences

- Without a price source, someone with many shares has to type prices. That's the cost of working offline and respecting
  the sources' terms.
- Average cost may differ from what a tax form asks for.
- Calculating history on read keeps it always correct after a correction, but it has to be measured with long histories.

## Alternatives considered

- **First in, first out for gains.** Common for taxes in some countries, but harder to follow, and no single method
  suits every country.
- **Turning on a free price source for everyone.** Easier, but its terms or limits could break it, and it would share
  symbols without anyone having chosen that.
- **Purchases that always move cash.** More like a bank statement, but it forces people to track every deposit into
  their broker, and balances they typed would change on their own.
- **Shares before property.** Property goes first because it's small, needs no migration and completes net worth.
