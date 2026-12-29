# ADR-0036: Guide pages inside the app

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

ADR-0027 plans the plain-language guide as pages at `/docs`, when phase 2 is done. Today it's two files, `docs/how-it-works.md`
and `docs/how-it-works.es.md`, that only someone with the code can read. Those files stay the only source of the text.

## Decision

### 1. Pages

- `/docs` has the introduction ("Before you start") and the list of topics. Then one page per numbered section: accounts and
  deposits, coverage, your own coverage, when an institution fails, debts, alerts, and glossary.
- Addresses are the same in every language and don't depend on the titles: `/docs/coverage` in English and
  `/es/docs/coverage` in Spanish (the other way round until ADR-0044). Changing the language keeps the page.
- Each page has a link to the previous and next topic, and links to its own subsections.

### 2. Layout

- A side menu with the topics on a computer; on a phone, the same menu folded at the top.
- Our own type, colors and components, light and dark. Wide tables scroll inside themselves on a phone.
- **[unconfirmed]** is shown with the same mark the coverage page uses.

### 3. Who can read it and how they get there

- Anyone, without signing in. Included when self-hosting; it needs no setting, since it holds no data.
- A "Guide" link at the foot of every signed-in page, on the sign-in page and in the calculator. The phone's bottom bar is
  already full, so it isn't added there.
- "How this works" on the coverage, alerts, calendar and failure pages, straight to their topic.

### 4. How it's built

- A command, `pnpm guide:compile`, turns the two files into data the app includes, as `pnpm packs:compile` does for packs. A
  check fails when that data is out of date, so the pages can't fall behind the files.
- The same check fails if the two languages don't have the same sections and subsections, or if a link leads nowhere.
- The app turns that data into its own components. It never inserts ready-made HTML.
- **One new dependency, only for development:** `marked` (MIT), which reads Markdown. It runs in that command, so nothing is
  added to what people download.
- No migration.

### 5. Links to design notes

- The files link to design notes, which are written for developers and live in the repository. The pages leave out those
  "Design note" sentences. The files keep them.

### 6. Search

- None for now. There are seven topics, and the browser's own search works inside each one. It's considered again when
  phases 3 and 4 add topics.

### 7. Tests

- The compiler: sections, tables, links, design notes left out, and the errors in section 4.
- A browser test in both languages, on desktop and mobile: reading without signing in, the menu, changing language on a
  topic, and arriving from the coverage page.

## Consequences

- Changing the guide means running a command, and the check reminds whoever forgets.
- The guide can only use the Markdown that the app knows how to show. Anything else fails the check instead of showing wrong.
- After phases 3 and 4, a new numbered section in both files becomes a new page. Phase 3 added three (2026-12-28):
  investments and property, net worth and performance, and your data. Phase 4 added planning (2026-12-28). Their pages in the app link to them.

## Alternatives considered

- **Writing the pages directly in the app.** There would be two texts to keep equal.
- **Reading the files when a page is opened.** It needs the Markdown reader in the running app, and mistakes would show up
  only when someone opens the page.
- **A separate documentation site.** Another thing to run and publish, and it wouldn't come with self-hosting.
- **Reading Markdown with our own code.** No dependency, but tables and nested emphasis are easy to get wrong.
