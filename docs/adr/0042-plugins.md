# ADR-0042: Plugins (design note)

- **Status:** proposed. Nothing is built; the owner decides if and when.
- **Date:** 2026-12-28

## Context

People will want Tego to do things we don't plan: another source of prices, a bank's own file format, a report, a message to
their phone. A plugin lets someone add that without changing Tego. It's also the easiest way to lose a household's data:
code that runs inside the app can read everything the app can, including the database password.

Three ways to extend Tego already exist, and each one says something about what a plugin needs:

| Today                            | What it adds                                    | What it can see                     |
| -------------------------------- | ----------------------------------------------- | ----------------------------------- |
| Country packs (ADR-0006)         | Rules, names, calendars, limits. Data, no code  | Nothing                             |
| Provider interfaces (ADR-0012)   | Sources of prices and rates, compiled into Tego | Everything: it's part of the app    |
| Public API with a key (ADR-0040) | Any program outside Tego                        | One household, reading unless asked |

## Decision

### 1. No code from others inside the app

Tego doesn't load code at run time: no uploads, no folder of plugins, no package named in a setting. JavaScript can't be
reliably confined inside the same process, so a permission list there would promise something we can't keep.

### 2. A plugin is a separate program

There are two kinds, by who starts the conversation:

- **It calls Tego.** Reports, spreadsheets, a script that brings balances from a bank. This works today with an API key:
  one household, reading unless its owner chose otherwise, with an expiry date, and it can be deleted at any time.
- **Tego calls it.** A source of prices, exchange rates or statement rows. This is what would be new.

### 3. How Tego would call one

- A new provider in `@tego/providers` that asks a program over HTTP and implements the interfaces of ADR-0012. The rest of
  Tego doesn't notice the difference.
- **Only whoever runs the installation adds one,** in its settings: an id, an address, what it's for and a secret. No
  household can type an address, because then Tego could be made to call places inside its own network.
- **It's asked only for what it needs:** a symbol, a currency, a date. Never names, amounts, emails, or which household
  is asking.
- **A file parser is the exception,** since a statement is personal. It would be off by default, and the import page would
  say which program reads the file before sending it.
- **Its answers aren't trusted.** They're checked like any outside input, with a limit of size and time. A wrong answer is a
  source that failed, not an error of the app.
- Its id is saved as the source of each value, so a household sees where a price came from, and its values can be found if it
  turns out to be wrong.
- It never writes in the database. Tego does, after checking.

### 4. Left out

- Plugins that change Tego's pages. They would see what the person sees, and break with each redesign.
- Plugins that change coverage or its rules. Those are packs, with sources and tests.
- A store or a list of recommended plugins. Listing one would look like vouching for it.

### 5. License

- Code compiled into Tego is under the AGPL, like the rest.
- Whether a separate program that only talks over HTTP may have another license is a legal question. A lawyer answers it before we
  say anything about it in public.

### 6. When to build it

Not now. The first kind already works. The second is worth building when there's one real source that can't be a provider of
Tego's own, for example because its terms don't allow including it. Then:

1. The provider that calls a program, for prices only, with an example program and its tests.
2. Exchange rates, with the same shape.
3. File parsers, after deciding with the owner how consent is asked.

No step needs a database change: sources are already saved with each value. Settings live in the installation's environment.

## Consequences

- Someone who wants a plugin has to run another program. That's harder than pressing "install", and it's the price of keeping
  households' data apart from code nobody reviewed.
- The provider interfaces become a public contract the day the first program uses them, so they need a version from then on.
- With no plugins, the public API is what we improve first when someone asks for something Tego doesn't do.

## Alternatives considered

- **Packages installed next to Tego.** The easiest to write, and each one could read every household.
- **WebAssembly inside the app.** It does isolate code, and suits file parsers: bytes in, rows out. It asks authors to learn
  more tools and us to maintain the bridge. It's considered again at step 3, where not sending a statement anywhere is worth it.
- **Scripts written in the app's settings.** The same risk as uploads, with fewer reviews.
