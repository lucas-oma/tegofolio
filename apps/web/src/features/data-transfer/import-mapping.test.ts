// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import {
  applyMapping,
  findUnansweredFields,
  listWords,
  suggestMapping,
  type ImportChoices,
  type ImportMapping,
} from "./import-mapping";
import { openTable, readTable } from "./read-table";

const choices: ImportChoices = {
  account: [
    { value: "a1", label: "Broker" },
    { value: "a2", label: "Bank" },
  ],
  product: [
    { value: "stock", label: "Acciones" },
    { value: "etf", label: "ETF" },
  ],
  currency: [
    { value: "USD", label: "USD" },
    { value: "PYG", label: "PYG" },
  ],
};
const FILE = `My broker report
Fecha;Operación;Símbolo;Cantidad;Precio;Importe;Comisión;Notas
25/02/2026;Compra;EXMP;10;100,00;1.000,00;5,00;x
26/02/2026;Venta;EXMP;-4;110,00;440,00;5,00;
27/02/2026;Transferencia;;;;99,00;;
`;
const load = (text: string) => {
  const table = readTable(text);
  if ("error" in table) throw new Error(table.error);
  return table;
};

const mapping: ImportMapping = {
  columns: {
    date: "Fecha",
    type: "Operación",
    symbol: "Símbolo",
    quantity: "Cantidad",
    amount: "Importe",
    fee: "Comisión",
  },
  fixed: { account: "a1" },
  choices: { type: { compra: "buy", venta: "sell", transferencia: "ignore" } },
  dateOrder: "day_first",
  decimalSeparator: ",",
};

describe("suggestMapping", () => {
  it("recognizes usual headings and words, and leaves the rest to the person", () => {
    const suggested = suggestMapping("investment_entries", openTable(load(FILE).rows, 1), {
      choices,
      labels: {},
    });
    expect(suggested.columns).toMatchObject({ ...mapping.columns, unit_price: "Precio" });
    expect(suggested.choices.type).toEqual({ compra: "buy", venta: "sell" });
    expect(suggested.dateOrder).toBe("day_first");
    expect(suggested.decimalSeparator).toBe(",");
    expect(findUnansweredFields("investment_entries", suggested, openTable(load(FILE).rows, 1))).toEqual([
      { field: "account" },
      { field: "type", words: ["Transferencia"] },
    ]);
  });

  it("asks when dates or numbers can be read two ways", () => {
    const table = openTable(load('date,type,symbol,amount\n01/02/2026,buy,X,"1,234"\n').rows, 0);
    const suggested = suggestMapping("investment_entries", table, { choices, labels: {} });
    expect(suggested.dateOrder).toBeUndefined();
    expect(suggested.decimalSeparator).toBeUndefined();
    const questions = findUnansweredFields("investment_entries", suggested, table).map(({ field }) => field);
    expect(questions).toEqual(["account", "date_order", "decimal_separator"]);
  });
});

describe("listWords", () => {
  it("lists each different word once, as the file writes it", () => {
    // The line above has the same word as the heading.
    const table = openTable(load("Type,all\nType,x\nBuy,1\nBUY ,2\nSell,3\n,4\n").rows, 1);
    expect(listWords(table, "Type")).toEqual(["Buy", "Sell"]);
  });
});

describe("applyMapping", () => {
  it("turns the file's rows into plain values, with their line", () => {
    const applied = applyMapping("investment_entries", mapping, load(FILE).rows);
    if ("missingColumns" in applied) throw new Error("columns");
    expect(applied.rows.map(({ line }) => line)).toEqual([3, 4, 5]);
    expect(applied.rows[1]?.cells).toEqual({
      account: { value: "a1" },
      date: { value: "2026-02-26" },
      type: { value: "sell" },
      symbol: { value: "EXMP" },
      quantity: { value: "4", isNegative: true },
      amount: { value: "440.00" },
      fee: { value: "5.00" },
    });
    expect(applied.rows[2]?.cells.type).toEqual({ value: "ignore" });
  });

  it("marks what it can't read instead of guessing", () => {
    const text = "Fecha;Operación;Símbolo;Cantidad;Importe;Comisión\n31/02/2026;Canje;X;diez;1.5;\n";
    const applied = applyMapping("investment_entries", mapping, load(text).rows);
    if ("missingColumns" in applied) throw new Error("columns");
    expect(applied.rows[0]?.cells).toMatchObject({
      date: { error: "invalid_date" },
      type: { error: "unknown_word", raw: "Canje" },
      quantity: { error: "invalid_amount" },
      amount: { error: "invalid_amount" },
    });
    expect(applied.rows[0]?.cells).not.toHaveProperty("fee");
  });

  it("says which columns a template needs that the file doesn't have", () => {
    const applied = applyMapping("investment_entries", mapping, load("Fecha;Importe\n1;2\n").rows);
    expect(applied).toEqual({ missingColumns: ["Operación", "Símbolo", "Cantidad", "Comisión"] });
  });
});
