# ADR-0026: English UI and language-agnostic browser tests

- **Status:** accepted
- **Date:** 2026-11-17

## Context

Phase 1 ends with the English catalog (`en.json`). Browser tests had Spanish labels and Paraguayan number
formats written into them, so they couldn't check English. They also broke on any wording change.

## Decision

- **English is a full UI language:**
  - `en.json` has every key of `es.json` (enforced by `pnpm messages:check`);
  - routes live under `/en/…` (without a prefix since ADR-0044), with US formats (`en-US`) for money, numbers and dates;
  - the PY pack has English labels that keep the local product names with their meaning
    ("CDA (savings deposit certificate)").
- **Language switcher:** a footer on every signed-in page and on sign-in and sign-up. The mobile tab bar
  stays at five icons.
- **Browser tests never write UI text themselves:**
  - `e2e/fixtures.ts` gives each test `t()` (ICU via `intl-messageformat`, the formatter next-intl uses),
    the app's own formatters (`fmt.money`, `fmt.number`, `fmt.date`, `fmt.month`, `fmt.product`) and
    `matchCount()` for plural messages with counts that depend on today's date;
  - a missing key throws.
- **Every test runs in every language, on desktop and mobile:** projects `desktop-es`, `mobile-es`,
  `desktop-en`, `mobile-en`, with the language in project metadata and the base URL per language.

## Consequences

- Rewording a message doesn't break tests; a missing or mistranslated key does.
- Adding a language means its catalog, its formatting locale, and one entry in the Playwright language list.

## Alternatives considered

- **Test IDs instead of labels.** They're language-independent, but they no longer check that fields have
  accessible labels.
- **English-only tests.** Spanish is the launch language and has its own number formats, which must stay
  tested.
