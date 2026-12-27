# ADR-0039: Import any CSV, with templates

- **Status:** accepted (owner, 2026-12-26)
- **Date:** 2026-12-26

## Context

ADR-0025 imports deposits from Tego's own file. Banks and brokers export files with other columns, words, dates and
numbers. ADR-0037 §6 lets the person say which column is which, check a preview and save that choice.

## Decision

1. **Three kinds of file**, chosen first:
   - **Deposits**, as in ADR-0025.
   - **What's held today:** shares, funds and coins, with their units and, if known, their cost and price.
   - **Purchases, sales, dividends, fees and splits.** Each row must match an investment already in Tego, by symbol or
     name within the account. One that isn't there is an error; nothing is created by guessing.
2. **The person matches the columns.** Tego suggests a match from the headings and never imports without a preview. A
   column missing from the file, such as the account or the currency, can have one value for every row.
3. **Words, dates and numbers are part of the match.** The person says what each word means (for example, "Compra" is a
   purchase), whether dates start with the day, the month or the year, and which decimal separator is used. If a date or
   number can be read two ways, Tego asks.
4. **Every row passes the same checks as the forms**, through the same services. Rows are recorded from oldest to newest,
   so a sale finds its purchase.
5. **Duplicates are skipped.** Deposits keep the rule of ADR-0025. Something held is a duplicate if the account already
   has it. For purchases and the rest, rows are counted: if the file has two equal ones and Tego has one, one is added.
   Two equal purchases on the same day can both be real.
6. **A template keeps only the match:** its name, the kind and the settings above. It never keeps rows of the file, and
   the file isn't stored. Saving with the same name replaces it. Deleting it changes nothing already imported.
7. **Limits stay:** 500 rows and 1,000,000 characters per file. Lines above the headings can be skipped, and tabs are
   accepted between columns.

## Database

One new table, `import_templates`: `id`, `tenant_id`, `name`, `kind`, `mapping` (JSON, validated on every read), and
`created_at` / `updated_at`. The name is unique in the household. ADR-0037 listed only the household, name and columns; the
kind is added because the same column means different things in each. No existing table changes.

## As built

- A page of its own, `/data/import`, linked from "Your data". Tego's own deposits file keeps its simpler import.
- The browser reads the file to show its columns and suggest a match. The server reads it again and checks everything.
- A year at the start of a date is recognized, so Tego only asks whether the day or the month comes first, and only when
  the dates don't settle it. The same goes for the decimal separator.
- The row with the headings is found by its headings, so the lines above it can change between files.
- Signs: a purchase, a fee, or units sold can have a minus or not. A minus on a dividend or on the total of a sale is an
  error, because it usually means something was taken back.
- The total can be worked out from the units and the price of one. A split needs its ratio in its own column.
- Something held that appears twice in one file is an error, not a duplicate: skipping the second would lose its units.
- Advanced terms of a deposit come from the product's usual ones. Only Tego's own file can carry them.
- Rows are recorded one by one. If something stops halfway, importing the file again adds only what's missing.

## Consequences

- Most files from a bank or broker can be loaded without waiting for a specific reader.
- Purchases for something new need it added first, by hand or with a file of what's held.
- Statements of savings accounts aren't included: Tego follows those by their balance. PDF and Excel files aren't either.

## Alternatives considered

- **A reader for each bank.** It needs sample files and breaks when the bank changes them. Templates cover the same need.
- **Templates shared between households.** They would need review and moderation. Not now.
- **Keeping the file.** It holds more personal data than Tego needs.
