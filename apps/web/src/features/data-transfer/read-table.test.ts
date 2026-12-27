// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { decodeCsv, findHeadingIndex, guessHeadingIndex, labelHeadings, readTable } from "./read-table";

const bytes = (...values: number[]) => new Uint8Array(values);
const rowsOf = (text: string) => {
  const table = readTable(text);
  if ("error" in table) throw new Error(table.error);
  return table;
};

describe("decodeCsv", () => {
  it("reads UTF-8, UTF-16 and the older Windows encoding", () => {
    expect(decodeCsv(new TextEncoder().encode("Operación"))).toBe("Operación");
    // "ó" is 0xf3 in Windows-1252, which isn't valid UTF-8.
    expect(decodeCsv(bytes(0x4f, 0xf3))).toBe("Oó");
    expect(decodeCsv(bytes(0xff, 0xfe, 0x4f, 0x00, 0xf3, 0x00))).toBe("Oó");
  });
});

describe("readTable", () => {
  it("finds the separator from the whole file, not from its first line", () => {
    expect(rowsOf("My broker, Inc.\n\nDate;Amount\n01/02/2026;1,5\n02/02/2026;2,5\n").rows).toEqual([
      { line: 1, cells: ["My broker, Inc."] },
      { line: 3, cells: ["Date", "Amount"] },
      { line: 4, cells: ["01/02/2026", "1,5"] },
      { line: 5, cells: ["02/02/2026", "2,5"] },
    ]);
    expect(rowsOf("a\tb\n1,5\t2\n").rows[1]?.cells).toEqual(["1,5", "2"]);
    expect(rowsOf("a,b\n1,2\n").rows[1]?.cells).toEqual(["1", "2"]);
  });

  it("keeps each row's line in the file when a cell has several lines", () => {
    expect(rowsOf('a,b\n"x\ny",1\nz,2\n').rows.map(({ line }) => line)).toEqual([1, 2, 4]);
  });

  it("reports a quote that never closes", () => {
    expect(readTable('a,b\n"x,1\n')).toEqual({ error: "unclosed_quote" });
  });
});

describe("headings", () => {
  const { rows } = rowsOf("Report;;\nFrom 2026;;\nDate;Amount;Amount\n1;2;3\n;5;6\n");

  it("guesses the first row with every cell filled in", () => {
    expect(guessHeadingIndex(rows)).toBe(2);
  });

  it("tells repeated and empty headings apart", () => {
    expect(labelHeadings(["Date", "Amount", " Amount ", ""])).toEqual(["Date", "Amount", "Amount (2)", "#4"]);
  });

  it("finds the row with the given headings, wherever it is", () => {
    expect(findHeadingIndex(rows, ["amount (2)", "Date"])).toBe(2);
    expect(findHeadingIndex(rows, ["Date", "Price"])).toBeUndefined();
  });
});
