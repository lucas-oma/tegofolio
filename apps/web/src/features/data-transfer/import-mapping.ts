// SPDX-License-Identifier: AGPL-3.0-only
import { type CsvRow } from "./csv";
import {
  guessDateOrder,
  guessDecimalSeparator,
  readFileDate,
  readFileNumber,
  type DateOrder,
  type DecimalSeparator,
} from "./file-values";
import {
  ENTRY_WORDS,
  FIELDS_BY_KIND,
  ONE_OF_BY_KIND,
  READING_BY_FIELD,
  USUAL_ENTRY_WORDS,
  USUAL_HEADINGS,
  type ImportField,
  type ImportKind,
} from "./import-fields";
import { normalizeLabel } from "./normalize-label";
import { findHeadingIndex, findMissingHeadings, listCells, openTable, type FileTable } from "./read-table";

/** How to read a file (ADR-0039 §2–3). Saved in a template, so it never holds the file's rows. */
export type ImportMapping = {
  /** The heading of each field's column. */
  readonly columns: Readonly<Partial<Record<ImportField, string>>>;
  /** One answer for every row, for fields the file doesn't have. */
  readonly fixed: Readonly<Partial<Record<ImportField, string>>>;
  /** For fields chosen from a list, what each of the file's words means. Words are normalized. */
  readonly choices: Readonly<Partial<Record<ImportField, Readonly<Record<string, string>>>>>;
  /** Left out while it can't be told: `findUnansweredFields` asks. */
  readonly dateOrder?: DateOrder | undefined;
  readonly decimalSeparator?: DecimalSeparator | undefined;
};

/** A saved way to read a file. */
export type ImportTemplate = {
  readonly id: string;
  readonly name: string;
  readonly kind: ImportKind;
  readonly mapping: ImportMapping;
};

/** The options of each field that's chosen from a list. */
export type ImportChoices = Readonly<
  Partial<Record<ImportField, readonly { readonly value: string; readonly label: string }[]>>
>;

/** A different word for each row isn't a list to choose from: it's probably the wrong column. */
export const MAX_WORDS = 60;

/** The different words in a column, each one once, as the file first writes it. */
export function listWords(table: FileTable, heading: string): string[] {
  const words = new Map<string, string>();
  for (const cell of listCells(table, heading)) {
    const key = normalizeLabel(cell);
    if (key !== "" && !words.has(key)) words.set(key, cell);
  }
  return [...words.values()];
}

/** What the file's words seem to mean. Those not recognized are left out, for the person to answer. */
export function suggestChoices(
  field: ImportField,
  words: readonly string[],
  choices: ImportChoices,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    words.flatMap((word) => {
      const key = normalizeLabel(word);
      const found =
        field === "type"
          ? ENTRY_WORDS.find((entry) => USUAL_ENTRY_WORDS[entry].includes(key))
          : choices[field]?.find(
              ({ value, label }) => normalizeLabel(label) === key || normalizeLabel(value) === key,
            )?.value;
      return found === undefined ? [] : [[key, found] as const];
    }),
  );
}

const listFieldsRead = (kind: ImportKind, reading: "date" | "number"): ImportField[] =>
  FIELDS_BY_KIND[kind].flatMap(({ field }) => (READING_BY_FIELD[field] === reading ? [field] : []));

/** How dates and numbers seem to be written in the chosen columns; `undefined` if it can't be told. */
export function suggestFormats(
  kind: ImportKind,
  columns: ImportMapping["columns"],
  table: FileTable,
): Pick<ImportMapping, "dateOrder" | "decimalSeparator"> {
  const listValues = (reading: "date" | "number") =>
    listFieldsRead(kind, reading).flatMap((field) => {
      const heading = columns[field];
      return heading === undefined ? [] : listCells(table, heading);
    });
  return {
    dateOrder: guessDateOrder(listValues("date")),
    decimalSeparator: guessDecimalSeparator(listValues("number")),
  };
}

/** A first match from the headings and words of the file, for the person to check. */
export function suggestMapping(
  kind: ImportKind,
  table: FileTable,
  options: {
    readonly choices: ImportChoices;
    /** What the screen calls each field. */
    readonly labels: Readonly<Partial<Record<ImportField, string>>>;
  },
): ImportMapping {
  const free = [...table.headings];
  const columns: Partial<Record<ImportField, string>> = {};
  for (const { field } of FIELDS_BY_KIND[kind]) {
    const known = [options.labels[field] ?? "", field, ...USUAL_HEADINGS[field]].map(normalizeLabel);
    const position = free.findIndex((heading) => known.includes(normalizeLabel(heading)));
    if (position !== -1) columns[field] = free.splice(position, 1)[0] ?? "";
  }
  const choices: Partial<Record<ImportField, Readonly<Record<string, string>>>> = {};
  for (const { field } of FIELDS_BY_KIND[kind]) {
    const heading = columns[field];
    if (heading === undefined || READING_BY_FIELD[field] !== "choice") continue;
    choices[field] = suggestChoices(field, listWords(table, heading), options.choices);
  }
  return { columns, fixed: {}, choices, ...suggestFormats(kind, columns, table) };
}

/** Something the person still has to answer before the file can be read. */
export type UnansweredField = {
  readonly field: ImportField | "date_order" | "decimal_separator";
  /** The words whose meaning isn't known, when the column is chosen. */
  readonly words?: readonly string[];
};

/** What's missing to read the file, in the order it's asked. */
export function findUnansweredFields(
  kind: ImportKind,
  mapping: ImportMapping,
  table: FileTable,
): UnansweredField[] {
  const isAnswered = (field: ImportField) =>
    mapping.columns[field] !== undefined || (mapping.fixed[field] ?? "") !== "";
  const unanswered = FIELDS_BY_KIND[kind].flatMap(({ field, isRequired }): UnansweredField[] => {
    if (!isAnswered(field)) {
      const group = ONE_OF_BY_KIND[kind].find((fields) => fields[0] === field);
      return isRequired || (group !== undefined && !group.some(isAnswered)) ? [{ field }] : [];
    }
    const heading = mapping.columns[field];
    if (heading === undefined || READING_BY_FIELD[field] !== "choice") return [];
    const known = mapping.choices[field] ?? {};
    const words = listWords(table, heading).filter((word) => !Object.hasOwn(known, normalizeLabel(word)));
    return words.length === 0 ? [] : [{ field, words }];
  });
  const hasColumn = (reading: "date" | "number") =>
    listFieldsRead(kind, reading).some((field) => mapping.columns[field] !== undefined);
  if (mapping.dateOrder === undefined && hasColumn("date")) unanswered.push({ field: "date_order" });
  if (mapping.decimalSeparator === undefined && hasColumn("number")) {
    unanswered.push({ field: "decimal_separator" });
  }
  return unanswered;
}

/** A cell, read: dates as `YYYY-MM-DD`, numbers as plain decimals, words as what they mean. */
export type ReadCell =
  | { readonly value: string; readonly isNegative?: true }
  | { readonly error: "invalid_date" | "invalid_amount" }
  | { readonly error: "unknown_word"; readonly raw: string };

/** A row, read. Empty cells aren't in it. */
export type MappedRow = {
  readonly line: number;
  readonly cells: Readonly<Partial<Record<ImportField, ReadCell>>>;
};

function readCell(field: ImportField, raw: string, mapping: ImportMapping): ReadCell {
  switch (READING_BY_FIELD[field]) {
    case "text":
      return { value: raw };
    case "date": {
      const value = mapping.dateOrder === undefined ? undefined : readFileDate(raw, mapping.dateOrder);
      return value === undefined ? { error: "invalid_date" } : { value };
    }
    case "number": {
      const { decimalSeparator } = mapping;
      const number = decimalSeparator === undefined ? undefined : readFileNumber(raw, decimalSeparator);
      if (number === undefined) return { error: "invalid_amount" };
      return number.isNegative ? { value: number.value, isNegative: true } : { value: number.value };
    }
    case "choice": {
      const known = mapping.choices[field] ?? {};
      const key = normalizeLabel(raw);
      const value = Object.hasOwn(known, key) ? known[key] : undefined;
      return value === undefined ? { error: "unknown_word", raw } : { value };
    }
  }
}

/** The file's rows as plain values, or the columns it doesn't have. */
export function applyMapping(
  kind: ImportKind,
  mapping: ImportMapping,
  rows: readonly CsvRow[],
): { readonly rows: readonly MappedRow[] } | { readonly missingColumns: readonly string[] } {
  const fields = FIELDS_BY_KIND[kind].map(({ field }) => field);
  const headings = fields.flatMap((field) => mapping.columns[field] ?? []);
  const headingIndex = findHeadingIndex(rows, headings);
  if (headingIndex === undefined) {
    const missing = rows.map(({ cells }) => findMissingHeadings(cells, headings));
    const fewest = Math.min(...missing.map(({ length }) => length));
    return { missingColumns: missing.find(({ length }) => length === fewest) ?? headings };
  }
  const table = openTable(rows, headingIndex);
  const labels = table.headings.map(normalizeLabel);
  return {
    rows: table.rows.map(({ line, cells: rawCells }) => {
      const cells: Partial<Record<ImportField, ReadCell>> = {};
      for (const field of fields) {
        const heading = mapping.columns[field];
        const fixed = mapping.fixed[field];
        if (heading === undefined) {
          if (fixed !== undefined) cells[field] = { value: fixed };
          continue;
        }
        const raw = (rawCells[labels.indexOf(normalizeLabel(heading))] ?? "").trim();
        if (raw !== "") cells[field] = readCell(field, raw, mapping);
      }
      return { line, cells };
    }),
  };
}
