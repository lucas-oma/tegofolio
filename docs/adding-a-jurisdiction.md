# Adding a jurisdiction pack

A jurisdiction pack teaches Tego one country's rules **as data**. Adding a country should never require
changes to the engine. If it does, the scheme schema is extended first, with an ADR (ADR-0007).

## 1. Create the folder

Copy `packages/jurisdictions/py/` to `packages/jurisdictions/<cc>/`, where `<cc>` is the lowercase ISO
3166-1 alpha-2 code. Then add a `package.json` named `@tego/jurisdictions-<cc>`.

```
<cc>/
├─ pack.yaml                 # code, currency, default_locale, version, status, maintainers
├─ schemes/<CC-ACRONYM>.yaml # one file per scheme; file name = scheme id
├─ parameters/<series>.yaml  # effective-dated series used by caps (e.g. a minimum wage)
├─ institutions.yaml         # seed list of institutions
├─ institution-directory.json # optional: a long official list to search (ADR-0035)
├─ instrument-aliases.yaml   # local product names → core instrument types
├─ calendars/<id>.yaml       # non-business days
├─ contribution-limits.yaml  # optional: annual limits for tax-advantaged accounts
├─ i18n/<language>.json      # labels for aliases and schemes (default language required)
└─ legal/                    # source texts referenced by `document:`
```

## 2. Write the data

- **YAML keys are `snake_case`, and values use the core English vocabulary** (`time_deposit`,
  `finance_company`, `equal_shares`…). Local names appear only as alias ids and in `i18n/`.
- **Decimals are quoted strings:** `amount: "250000"`, `multiplier: "75"`. Dates are quoted
  `"YYYY-MM-DD"`.
- **Every scheme version is complete:** restate every rule. YAML aliases (`*name`) are rejected.
- **Every rule has a source** under `sources:`. Use a `document:` committed in `legal/` and/or a `url:`,
  plus the `article:`.
- **Never guess.** If a value isn't confirmed, add `todo_verify:` with the open question. If you don't
  have a source yet, a source with only `todo_verify:` is allowed.

## 3. Validate

```sh
pnpm packs:validate <cc>       # schema, cross-references, translations
pnpm verification:generate     # refreshes docs/verification.md
pnpm test                      # includes golden tests
```

## 4. Add golden tests

Write tests from the law's own examples and from realistic depositor scenarios (over the cap, joint
accounts, debts netted, excluded instruments, foreign currency). Keep them next to the pack's other tests.

## 5. Status

A pack starts as `draft`. It can become `stable` only when `docs/verification.md` has no open items
for it.
