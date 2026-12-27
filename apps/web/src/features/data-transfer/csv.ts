// SPDX-License-Identifier: AGPL-3.0-only

/** Field delimiters Tego reads and writes: `;` (spreadsheets in comma-decimal locales) and `,`. */
export type CsvDelimiter = ";" | ",";

const FORMULA_START = /^[=+\-@\t\r]/;

/** UTF-8 byte-order mark, so spreadsheets detect the encoding. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

function quoteIfNeeded(value: string, delimiter: CsvDelimiter): string {
  return value.includes(delimiter) || value.includes('"') || value.includes("\n") || value.includes("\r")
    ? `"${value.replaceAll('"', '""')}"`
    : value;
}

/**
 * RFC 4180 CSV with a UTF-8 BOM (so spreadsheets detect the encoding) and CRLF line ends. Text that a
 * spreadsheet would evaluate as a formula (starting with `=`, `+`, `-`, `@`, tab or CR) is prefixed with
 * `'` (CSV injection guard). Callers pass numbers already formatted, without a sign.
 */
export function serializeCsv(
  rows: readonly (readonly string[])[],
  options: { readonly delimiter: CsvDelimiter },
): string {
  const lines = rows.map((row) =>
    row
      .map((value) => quoteIfNeeded(FORMULA_START.test(value) ? `'${value}` : value, options.delimiter))
      .join(options.delimiter),
  );
  return `${BYTE_ORDER_MARK}${lines.map((line) => `${line}\r\n`).join("")}`;
}

/** A row of a file, with the line where it starts (from 1). */
export type CsvRow = { readonly line: number; readonly cells: readonly string[] };

export const removeByteOrderMark = (text: string): string =>
  text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;

/**
 * Splits RFC 4180 text into rows: quoted fields with `""` escapes, delimiters and newlines inside quotes, LF
 * or CRLF. Rows without any text are skipped. `undefined` if a quote never closes.
 */
export function splitCsv(source: string, delimiter: string): CsvRow[] | undefined {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let firstLine = 1;
  const endRow = () => {
    cells.push(field);
    if (cells.some((value) => value !== "")) rows.push({ line: firstLine, cells });
    cells = [];
    field = "";
  };
  for (let index = 0; index < source.length; index += 1) {
    const character = source.charAt(index);
    const isLineEnd =
      character === "\n" || (character === "\r" && (!inQuotes || source.charAt(index + 1) !== "\n"));
    if (isLineEnd) line += 1;
    if (inQuotes) {
      if (character === '"' && source.charAt(index + 1) === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        inQuotes = false;
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"') {
      inQuotes = true;
    } else if (character === delimiter) {
      cells.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source.charAt(index + 1) === "\n") index += 1;
      endRow();
      firstLine = line;
    } else {
      field += character;
    }
  }
  if (inQuotes) return undefined;
  endRow();
  return rows;
}

/**
 * Parses a file in Tego's own format. The delimiter is detected from the header line (`;` if present outside
 * quotes, else `,`). Blank lines are skipped; a BOM is ignored.
 */
export function parseCsv(
  text: string,
): { readonly delimiter: CsvDelimiter; readonly rows: string[][] } | { readonly error: "unclosed_quote" } {
  const source = removeByteOrderMark(text);
  const firstLine = source.split(/\r?\n/, 1)[0] ?? "";
  const delimiter: CsvDelimiter = firstLine.replace(/"[^"]*"/g, "").includes(";") ? ";" : ",";
  const rows = splitCsv(source, delimiter);
  return rows === undefined
    ? { error: "unclosed_quote" }
    : { delimiter, rows: rows.map(({ cells }) => [...cells]) };
}
