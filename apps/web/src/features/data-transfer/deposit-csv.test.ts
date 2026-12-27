// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  createRate,
  parseCurrencyCode,
  parseIsoDate,
  type FixedRateTerms,
  type IsoDate,
} from "@tego/core";
import { describe, expect, it } from "vitest";

import { GENERIC_DEPOSIT_DEFAULTS, type DepositProductOption } from "../fixed-income/deposit-defaults";
import { parseCsv, serializeCsv } from "./csv";
import {
  buildDepositRows,
  DEPOSIT_COLUMNS,
  readDepositRows,
  VALUE_GROUPS,
  type CsvVocabulary,
  type ValueGroup,
} from "./deposit-csv";
import { normalizeLabel } from "./normalize-label";

function d(value: string): IsoDate {
  const parsed = parseIsoDate(value);
  if (!parsed.ok) throw new Error(value);
  return parsed.value;
}

const pyg = parseCurrencyCode("PYG");
if (!pyg.ok) throw new Error("PYG");

const HEADERS: Record<string, string> = {
  account: "Cuenta",
  product: "Producto",
  principal: "Capital",
  start_date: "Inicio",
};
const VALUES: Record<string, string> = {
  monthly: "Mensual",
  act_365_fixed: "Días reales / 365",
  not_allowed: "No se puede cancelar antes",
};

/** A small vocabulary: a few Spanish labels; everything else falls back to the code. */
const vocabulary: CsvVocabulary = {
  header: (column) => HEADERS[column] ?? column,
  value: (_group, code) => VALUES[code] ?? code,
  headerAliases: new Map(
    DEPOSIT_COLUMNS.flatMap((column) => [
      [normalizeLabel(column), column] as const,
      [normalizeLabel(HEADERS[column] ?? column), column] as const,
    ]),
  ),
  valueAliases: Object.fromEntries(
    Object.entries(VALUE_GROUPS).map(([group, codes]) => [
      group,
      new Map(
        codes.flatMap((code) => [
          [normalizeLabel(code), code] as const,
          [normalizeLabel(VALUES[code] ?? code), code] as const,
        ]),
      ),
    ]),
  ) as Record<ValueGroup, Map<string, string>>,
};

const cda: DepositProductOption = {
  value: "time_deposit:cda",
  label: "CDA (Certificado de Depósito de Ahorro)",
  group: "local",
  defaults: { ...GENERIC_DEPOSIT_DEFAULTS, couponFrequency: "monthly" },
};
const generic: DepositProductOption = {
  value: "time_deposit",
  label: "Plazo fijo",
  group: "generic",
  defaults: null,
};
const accounts = [
  { id: "0195f3f0-0000-7000-8000-000000000001", name: "Cuenta principal", jurisdictionCode: "py" },
  { id: "0195f3f0-0000-7000-8000-000000000002", name: "Ahorro", jurisdictionCode: "py" },
  { id: "0195f3f0-0000-7000-8000-000000000003", name: "Ahorro", jurisdictionCode: "py" },
];
const institutions = [
  { id: "0195f3f0-0000-7000-8000-000000000011", name: "Banco Emisor" },
  { id: "0195f3f0-0000-7000-8000-000000000012", name: "Repetido" },
  { id: "0195f3f0-0000-7000-8000-000000000013", name: "Repetido" },
];
const read = (text: string) => {
  const parsed = parseCsv(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return readDepositRows(parsed.rows, {
    delimiter: parsed.delimiter,
    vocabulary,
    accounts,
    institutions,
    productsFor: () => [cda, generic],
  });
};

const terms: FixedRateTerms = {
  principal: createMoney("100000000", pyg.value),
  startDate: d("2026-01-15"),
  maturityDate: d("2027-01-15"),
  rate: createRate("0.095"),
  couponFrequency: "monthly",
  dayCount: "act_365_fixed",
  compounding: "simple",
  businessDayConvention: "following",
  earlyRedemption: { type: "not_allowed" },
};

describe("deposits file", () => {
  it("exports translated headers and values with comma decimals in semicolon files", () => {
    const rows = buildDepositRows(
      [
        {
          accountName: "Cuenta principal",
          institutionName: "Banco",
          issuerName: null,
          productLabel: cda.label,
          name: "CDA casa",
          terms,
          isRenewed: false,
        },
      ],
      { vocabulary, delimiter: ";" },
    );
    expect(rows[0]?.slice(0, 4)).toEqual(["Cuenta", "institution", "issuer", "Producto"]);
    expect(rows[1]).toEqual([
      "Cuenta principal",
      "Banco",
      "",
      cda.label,
      "CDA casa",
      "PYG",
      "100000000",
      "9,5",
      "2026-01-15",
      "2027-01-15",
      "Mensual",
      "Días reales / 365",
      "following",
      "simple",
      "No se puede cancelar antes",
      "",
      "open",
    ]);
  });

  it("imports what it exports", () => {
    const exported = buildDepositRows(
      [
        {
          accountName: "Cuenta principal",
          institutionName: null,
          issuerName: "Banco Emisor",
          productLabel: cda.label,
          name: "CDA casa",
          terms,
          isRenewed: false,
        },
      ],
      { vocabulary, delimiter: ";" },
    );
    const result = read(serializeCsv(exported, { delimiter: ";" }));
    if (!("rows" in result)) throw new Error("missing columns");
    expect(result.rows[0]?.errors).toEqual([]);
    expect(result.rows[0]?.input).toEqual({
      accountId: accounts[0]?.id,
      instrumentType: "time_deposit",
      aliasKey: "cda",
      name: "CDA casa",
      issuerInstitutionId: institutions[0]?.id,
      currency: "PYG",
      principalAmount: "100000000",
      annualRatePercent: "9.5",
      startDate: "2026-01-15",
      maturityDate: "2027-01-15",
      couponFrequency: "monthly",
      dayCount: "act_365_fixed",
      compounding: "simple",
      businessDayConvention: "following",
      earlyRedemption: { type: "not_allowed" },
    });
  });

  it("fills technical columns from the product's defaults, and reads codes, dot decimals and spreadsheet dates", () => {
    const result = read(
      "account,product,name,currency,principal,annual_rate_percent,start_date,maturity_date\n" +
        "cuenta principal,cda,CDA,pyg,100000000,9.5,15/01/2026,2027-01-15\n",
    );
    if (!("rows" in result)) throw new Error("missing columns");
    expect(result.rows[0]?.input).toMatchObject({
      currency: "PYG",
      annualRatePercent: "9.5",
      startDate: "2026-01-15",
      couponFrequency: "monthly",
      dayCount: "act_365_fixed",
    });
  });

  it("explains every problem per row and cell, and lists missing columns", () => {
    expect(read("Cuenta;Producto\nx;y\n")).toEqual({
      missingColumns: ["name", "currency", "principal", "annual_rate_percent", "start_date", "maturity_date"],
    });
    const result = read(
      "Cuenta;Producto;name;currency;Capital;annual_rate_percent;Inicio;maturity_date;coupon_frequency\n" +
        "Nadie;cda;A;PYG;100;9,5;2026-01-15;2027-01-15;Mensual\n" +
        "Ahorro;Bono raro;B;PYG;cien;9,5;ayer;2027-01-15;Quincenal\n" +
        "Cuenta principal;Plazo fijo;C;PYG;1.000.000;8;2026-01-15;2027-01-15;\n",
    );
    if (!("rows" in result)) throw new Error("missing columns");
    expect(result.rows.map(({ line, errors }) => [line, errors])).toEqual([
      [2, [{ code: "unknown_account", column: "account" }]],
      [
        3,
        [
          { code: "ambiguous_account", column: "account" },
          { code: "unknown_product", column: "product" },
          { code: "invalid_amount", column: "principal" },
          { code: "invalid_date", column: "start_date" },
          { code: "invalid_value", column: "coupon_frequency" },
        ],
      ],
      [4, []],
    ]);
    // A generic product without pack defaults gets the generic ones; grouping dots are thousands.
    expect(result.rows[2]?.input).toMatchObject({
      principalAmount: "1000000",
      couponFrequency: "at_maturity",
    });
  });

  it("says which issuer it can't tell", () => {
    const row = (issuer: string) =>
      `account,issuer,product,name,currency,principal,annual_rate_percent,start_date,maturity_date\nCuenta principal,${issuer},cda,CDA,PYG,1000,9.5,2026-01-15,2027-01-15`;
    const errorsFor = (issuer: string) => {
      const result = read(row(issuer));
      if (!("rows" in result)) throw new Error("missing columns");
      return result.rows[0]?.errors;
    };
    expect(errorsFor("banco  EMISOR")).toEqual([]);
    expect(errorsFor("Nadie")).toEqual([{ code: "unknown_issuer", column: "issuer" }]);
    expect(errorsFor("Repetido")).toEqual([{ code: "ambiguous_issuer", column: "issuer" }]);
  });
});
