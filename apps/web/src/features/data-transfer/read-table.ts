// SPDX-License-Identifier: AGPL-3.0-only
import { removeByteOrderMark, splitCsv, type CsvRow } from "./csv";
import { normalizeLabel } from "./normalize-label";

/*
 * Reads the CSV of any bank or broker (ADR-0039). It runs in the browser, to show the columns as soon as a
 * file is chosen, and again on the server, which trusts nothing the browser worked out.
 */

/** The text of a file: UTF-8, UTF-16 if it says so, or the older Windows encoding many banks still use. */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const DELIMITERS = [";", "\t", ","] as const;

/** Whether most rows have the same number of cells, more than one: a sign of the right delimiter. */
function isRegular(rows: readonly CsvRow[]): boolean {
  const countByWidth = new Map<number, number>();
  for (const { cells } of rows) countByWidth.set(cells.length, (countByWidth.get(cells.length) ?? 0) + 1);
  return [...countByWidth].some(([width, count]) => width > 1 && count * 2 >= rows.length);
}

/** The file's rows, whatever separates its columns. Lines before the headings are kept. */
export function readTable(
  text: string,
): { readonly rows: readonly CsvRow[] } | { readonly error: "unclosed_quote" } {
  const source = removeByteOrderMark(text);
  const candidates = DELIMITERS.map((delimiter) => splitCsv(source, delimiter));
  const rows = candidates.find((candidate) => candidate !== undefined && isRegular(candidate));
  const fallback = rows ?? candidates.at(-1);
  return fallback === undefined ? { error: "unclosed_quote" } : { rows: fallback };
}

/** Headings are near the top; further down it's data. */
const MAX_LINES_BEFORE_HEADINGS = 30;

/** The first row with the most cells filled in: titles above it have fewer. */
export function guessHeadingIndex(rows: readonly CsvRow[]): number {
  const filled = rows
    .slice(0, MAX_LINES_BEFORE_HEADINGS)
    .map(({ cells }) => cells.filter((cell) => cell.trim() !== "").length);
  return Math.max(0, filled.indexOf(Math.max(...filled)));
}

/** Headings as the person chooses them: each one different, and none empty. */
export function labelHeadings(cells: readonly string[]): string[] {
  const countByLabel = new Map<string, number>();
  return cells.map((cell, index) => {
    const label = cell.trim();
    if (label === "") return `#${index + 1}`;
    const key = normalizeLabel(label);
    const count = (countByLabel.get(key) ?? 0) + 1;
    countByLabel.set(key, count);
    return count === 1 ? label : `${label} (${count})`;
  });
}

/** A file from its headings down. */
export type FileTable = { readonly headings: readonly string[]; readonly rows: readonly CsvRow[] };

/** The file with the given row as its headings. */
export const openTable = (rows: readonly CsvRow[], headingIndex: number): FileTable => ({
  headings: labelHeadings(rows[headingIndex]?.cells ?? []),
  rows: rows.slice(headingIndex + 1),
});

/** The cells of a column, by its heading. */
export function listCells({ headings, rows }: FileTable, heading: string): string[] {
  const column = headings.map(normalizeLabel).indexOf(normalizeLabel(heading));
  return column === -1 ? [] : rows.map(({ cells }) => (cells[column] ?? "").trim());
}

/** The wanted headings a row doesn't have. */
export function findMissingHeadings(cells: readonly string[], wanted: readonly string[]): string[] {
  const present = new Set(labelHeadings(cells).map(normalizeLabel));
  return wanted.filter((heading) => !present.has(normalizeLabel(heading)));
}

/** The row that has all the given headings: the lines above them can change from one file to the next. */
export function findHeadingIndex(rows: readonly CsvRow[], wanted: readonly string[]): number | undefined {
  const index = rows
    .slice(0, MAX_LINES_BEFORE_HEADINGS)
    .findIndex(({ cells }) => findMissingHeadings(cells, wanted).length === 0);
  return index === -1 ? undefined : index;
}
