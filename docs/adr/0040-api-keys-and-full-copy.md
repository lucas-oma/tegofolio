# ADR-0040: API keys, writing through the API, and a full copy

- **Status:** accepted (owner, 2026-12-27; the database change is shown to the owner before it is applied)
- **Date:** 2026-12-27

## Context

Step 3.8 of ADR-0037 has three parts: keys so other programs can use a household's data, writing through the API, and a
full copy that can be loaded again. All three affect security: a key works without a password, and a copy holds
everything.

What exists today:

- `/api/v1` has read-only endpoints (household, coverage, what-if, alerts) that only accept a browser session.
- The sign-in library's key plugin and its table are installed. Checked with a test: it stores only a hash of each key,
  can limit requests per key, and can check a permission. Signed-in people can already create keys at the library's own
  address (`/api/auth/api-key/create`), although those keys open nothing.
- A person can belong to more than one household, but the app only switches between their own and the example (ADR-0032).

## Decision

### 1. Keys

- **Created and deleted on a page, "API keys"**, linked from "Your data". Creating one asks for the password again, so a
  browser left open isn't enough.
- **Shown once.** Afterwards only its name, its first characters, what it can do, when it expires and when it was last
  used.
- **One household per key**, the one open when it's created. The server writes it; a request can't choose another.
- **Read-only by default.** Permission to write is a separate choice, with a warning.
- **Always expires:** 30 days, 90 days (the default) or a year.
- **Membership is checked on every request**, as with sessions (ADR-0008). A key stops working when its creator leaves the
  household or the household is deleted.
- **Sent only in the `Authorization: Bearer` header.** Never in the address, where it would end up in logs.
- **120 requests a minute per key**, then `429`. At most 10 keys per person and household.
- **What no key can do:** manage keys, sign-in or people, open another household, mark a failure, delete anything, or
  download the full copy.
- The library's own key addresses are turned off. Tego's page is the only way to create one. Keys created there before
  have no household, so they're refused.

### 2. Reading

- The existing endpoints accept keys too. New ones: accounts, products with their value, entries (in pages) and net worth.
- They use the same services as the screens, and are described in the OpenAPI document.

### 3. Writing

- Three things, those that change most often: **a balance**, **an investment's entry** (purchase, sale, dividend, fee or
  split) and **a price**. Creating or deleting accounts and products, failures and own coverage stay in the app for now.
- They only accept a key with permission to write, **never a browser session**, so another website can't use someone's
  open session to write.
- Every request passes the same checks as the forms.
- **Entries need an `Idempotency-Key` header.** Sending the same one again records nothing new; using it for something
  different is an error. Repeating a balance or a price for the same day already replaces it.
- Each write leaves a line in the audit log with the key's id, never amounts.

### 4. Full copy

- **Downloaded from "Your data"** as one JSON file with a version number: everything the household entered, its history
  with corrections, own coverage, failures, alert settings and import templates.
- **Never in it:** emails, passwords, sessions, keys, or data of the installation shared by everyone.
- It isn't encrypted. The page says it has names and amounts, and to keep it somewhere safe.
- **Loaded as a new household.** It never merges into, or changes, an existing one.
- The file isn't trusted: at most 20 MB, checked in full before writing, every id replaced by a new one, and all or
  nothing. A copy from a newer version of Tego is refused with an explanation.
- Banks from Tego's own lists are matched by their key. If the installation doesn't have one, the page says which.
- The person who loads it becomes its owner. Other people stay as names, without access.

### 5. More than one household

Loading a copy needs what ADR-0032 left out:

- A page, "Your households", to open one of them. At most 5 per person, besides the example.
- **Deleting a household**, which until now was only possible for the example. Only its owner can, by typing its name and
  their password, after being offered a copy. Without this, a copy loaded by mistake would stay forever. It can't be
  undone. The last one can't be deleted.
- Signing in opens the last one used instead of the oldest. Otherwise, after moving to another installation, the empty
  household created at sign-up would always open first.

## Database

One small change: `tenant_members.last_opened_at`, an optional date and time, to know which household to open. Shown to
the owner before it's applied. Keys need none: the plugin's table already has what they use.

## Build order

| Step | Delivers                                            |
| ---- | --------------------------------------------------- |
| 3.8a | Keys, their page, and reading                       |
| 3.8b | Writing balances, entries and prices                |
| 3.8c | Households: open, delete (with the database change) |
| 3.8d | Full copy: download and load                        |

## Tests, written first

- A key never reads or writes another household, even if its stored household is changed by hand.
- A read-only key can't write. An expired or deleted key, or one whose creator left, opens nothing.
- A browser session can't write through the API. A key can't create keys or download the copy.
- The key itself is never stored or logged.
- The same `Idempotency-Key` twice records one entry, also when both arrive at once.
- Download, load and compare: net worth, coverage, returns and history are the same as in the original.
- A damaged, altered, oversized or newer file writes nothing. A file can't reach another household by using its ids.
- A new tenant-owned table that isn't in the copy makes a test fail, so nothing is left out by accident.

## Consequences

- Programs of the person's own, such as a spreadsheet or a script, can use their data without their password.
- A stolen key with permission to write can add wrong entries until it's deleted or expires. They can be undone, and the
  audit log says which key made them.
- The copy's format becomes something to maintain: each database change must say how older copies are read.

## Alternatives considered

- **Keys of Tego's own, without the plugin.** Full control, but security code already written and maintained elsewhere is
  safer (ADR-0010).
- **Keys that never expire.** More convenient, but a forgotten key would work forever.
- **Writing everything through the API from the start.** Much more to protect and keep stable. More can be added when
  someone needs it.
- **An encrypted copy.** A forgotten password would make it useless. People can encrypt the file themselves.
- **Loading a copy into the open household.** Mixing two histories can't be done reliably (ADR-0037 §6).

## As built

**3.8a (keys and reading):**

- Keys could only read until 3.8b.
- Confirming the password has its own limit: five wrong attempts, then a wait of 15 minutes, counted per person. The
  sign-in library only limits requests that come from outside. Its own address for checking a password is turned off too.
- When a request has an `Authorization` header, only the key counts. A wrong key never falls back to the session.
- New endpoints: `/accounts`, `/positions` (what the app calls products), `/activities` and `/net-worth`. A position's
  value is the household's part today. At a failed institution it's marked `isFrozen`; what counts of it is in
  `/net-worth`.
- The limit of 10 keys is checked before creating one, so two requests at the same moment could go one over. It's there
  to keep the list manageable, not for security.

**3.8b (writing):**

- `PUT /positions/{id}/balances/{date}`, `PUT /positions/{id}/prices/{date}` and `POST /positions/{id}/activities`.
- An entry goes through the same service as the app's form. The API also refuses what the screens don't let anyone type:
  a balance in the future, an amount in another currency than the product's (nothing is converted), a balance for a
  deposit valued from its terms, which would be stored but never used, and fields it doesn't know, so a typo is never
  ignored.
- The `Idempotency-Key` is kept on the ledger entry itself, in a column that was already there. It's per household, not
  per key, so replacing a key doesn't record things twice. If the person undid the entry, sending it again doesn't bring
  it back.
- Each request is one transaction: the entry, the money it moves and its audit line are written together or not at all.

**3.8c (households):**

- Deleting has to offer a copy first, so its form arrived with 3.8d.
- Signing in never opens the example. Opening a household on one device doesn't change what another has open.
- A person with more than one household sees which one is open, with a link to change it, on every screen.
- When deleting, the name is checked before the password, so a typing mistake doesn't use up an attempt. The
  household's API keys are deleted too, now also with the example's.
- The sign-in library's own address for creating households is turned off. The limit of 5 is checked where new ones are
  created, which is loading a copy (3.8d).

**3.8d (full copy):**

- `GET /api/household-copies/{id}` downloads and `POST /api/household-copies` loads. Both only accept the browser's
  session. The page lists the person's households, and each can be copied without opening it.
- What the file has comes from the database schema, table by table. Two tests fail when the schema changes: one if a
  household's table is missing, another if a column was added or removed. That's when to raise the version and say how
  older copies are read.
- **Alerts aren't in it.** They're worked out again when it's loaded, so which ones were read is lost. Neither is who
  recorded each thing, because that's a person of the other installation.
- A checksum notices a damaged file. It isn't protection against someone who changes it on purpose; the other checks are.
- Ids inside the keys that link an entry to the money it moved are replaced too, so entries can still be undone.
- Before keeping it, Tego works out coverage, returns and alerts for the new household, in the same transaction. If that
  fails, the file is refused, instead of leaving a household that can't be opened or that stops the daily jobs.
- Missing banks, countries, schemes or official failures are named, and nothing is loaded. A second one with the same
  name gets a number: "Ana (2)".
- Each download is read back before it's sent: better an error than a copy that can't be loaded the day it's needed.
- Automatic prices and official exchange rates are shared data, so they aren't in it. Another installation gets them
  again from its own sources. Without one, those products have no price until someone types it.
- A file can follow many price symbols at once, which would use up the installation's daily requests. That matters only
  when strangers share an installation, so it's noted for the paid version.
- Measured: a file of 17.7 MB (53,000 balances) is written in 1.3 seconds and loaded in 4.2.
