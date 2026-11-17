// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { parseCsv, serializeCsv } from "./csv";

describe("serializeCsv", () => {
  it("writes a UTF-8 BOM, the chosen delimiter and CRLF line ends, quoting only when needed", () => {
    const text = serializeCsv(
      [
        ["Nombre", "Capital"],
        ["CDA; casa", "100000000"],
        ['Dice "hola"', "1"],
        ["Dos\nlíneas", "2"],
      ],
      { delimiter: ";" },
    );
    expect(text).toBe('﻿Nombre;Capital\r\n"CDA; casa";100000000\r\n"Dice ""hola""";1\r\n"Dos\nlíneas";2\r\n');
  });

  it("neutralizes text a spreadsheet would run as a formula", () => {
    const text = serializeCsv([["=HYPERLINK(1)", "+1", "-2", "@x", "\tx", "ok"]], { delimiter: "," });
    expect(text).toBe("﻿'=HYPERLINK(1),'+1,'-2,'@x,'\tx,ok\r\n");
  });
});

describe("parseCsv", () => {
  it("reads quoted fields, escaped quotes, embedded delimiters and newlines, and strips the BOM", () => {
    const parsed = parseCsv('﻿a;b\r\n"x; y";"di ""z"""\r\n"1\n2";3\n');
    expect(parsed).toEqual({
      delimiter: ";",
      rows: [
        ["a", "b"],
        ["x; y", 'di "z"'],
        ["1\n2", "3"],
      ],
    });
  });

  it("detects a comma delimiter and skips blank lines", () => {
    expect(parseCsv("a,b\n\n1,2\n")).toEqual({
      delimiter: ",",
      rows: [
        ["a", "b"],
        ["1", "2"],
      ],
    });
  });

  it("round-trips what it writes, except the formula guard's prefix", () => {
    const rows = [
      ["h1", "h2"],
      ["a;b", 'q"q'],
      ["línea\nnueva", ""],
    ];
    const parsed = parseCsv(serializeCsv(rows, { delimiter: ";" }));
    expect("rows" in parsed && parsed.rows).toEqual(rows);
  });

  it("reports an unclosed quote instead of guessing", () => {
    expect(parseCsv('a;b\n"open;1\n')).toEqual({ error: "unclosed_quote" });
  });
});
