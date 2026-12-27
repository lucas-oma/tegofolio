// SPDX-License-Identifier: AGPL-3.0-only
/** What a file can hold, in the order it's offered: the database's kinds, which the browser can't import. */
export const IMPORT_KIND_OPTIONS = ["investment_entries", "investments", "deposits"] as const;
export type ImportKind = (typeof IMPORT_KIND_OPTIONS)[number];

/** What Tego can read from a column. */
export const IMPORT_FIELDS = [
  "account",
  "type",
  "product",
  "date",
  "symbol",
  "name",
  "issuer",
  "currency",
  "quantity",
  "ratio",
  "amount",
  "unit_price",
  "fee",
  "cost",
  "unit_cost",
  "price",
  "principal",
  "annual_rate_percent",
  "start_date",
  "maturity_date",
  "coupon_frequency",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** What a row can be when the file lists purchases, sales and the rest. `ignore` skips it. */
export const ENTRY_WORDS = ["buy", "sell", "dividend", "fee", "split", "ignore"] as const;

/** How a field is read: as it is, as a number or a date, or as one of a list (an account, a currency…). */
type FieldReading = "text" | "number" | "date" | "choice";

export const READING_BY_FIELD: Readonly<Record<ImportField, FieldReading>> = {
  account: "choice",
  type: "choice",
  product: "choice",
  date: "date",
  symbol: "text",
  name: "text",
  issuer: "text",
  currency: "choice",
  quantity: "number",
  ratio: "number",
  amount: "number",
  unit_price: "number",
  fee: "number",
  cost: "number",
  unit_cost: "number",
  price: "number",
  principal: "number",
  annual_rate_percent: "number",
  start_date: "date",
  maturity_date: "date",
  coupon_frequency: "choice",
};

type KindField = {
  readonly field: ImportField;
  readonly isRequired: boolean;
  /** Whether one answer can stand for every row, when the file doesn't have the column. */
  readonly canBeFixed: boolean;
};
const field = (name: ImportField, options: Partial<Omit<KindField, "field">> = {}): KindField => ({
  field: name,
  isRequired: options.isRequired ?? false,
  canBeFixed: options.canBeFixed ?? false,
});
const REQUIRED = { isRequired: true };
const REQUIRED_OR_FIXED = { isRequired: true, canBeFixed: true };

/** The fields of each kind of file, in the order they're asked. */
export const FIELDS_BY_KIND: Readonly<Record<ImportKind, readonly KindField[]>> = {
  investment_entries: [
    field("account", REQUIRED_OR_FIXED),
    field("type", REQUIRED_OR_FIXED),
    field("date", REQUIRED),
    field("symbol"),
    field("name"),
    field("quantity"),
    field("amount"),
    field("unit_price"),
    field("fee"),
    field("ratio"),
    field("currency"),
  ],
  investments: [
    field("account", REQUIRED_OR_FIXED),
    field("product", REQUIRED_OR_FIXED),
    field("name", REQUIRED),
    field("symbol"),
    field("currency", REQUIRED_OR_FIXED),
    field("quantity", REQUIRED),
    field("date", REQUIRED_OR_FIXED),
    field("cost"),
    field("unit_cost"),
    field("price"),
  ],
  deposits: [
    field("account", REQUIRED_OR_FIXED),
    field("product", REQUIRED_OR_FIXED),
    field("name", REQUIRED),
    field("issuer"),
    field("currency", REQUIRED_OR_FIXED),
    field("principal", REQUIRED),
    field("annual_rate_percent", REQUIRED),
    field("start_date", REQUIRED),
    field("maturity_date", REQUIRED),
    field("coupon_frequency", { canBeFixed: true }),
  ],
};

/**
 * Of each group, one is enough: an investment is found by its symbol or its name, and a total can be worked
 * out from the price of one unit.
 */
export const ONE_OF_BY_KIND: Readonly<Record<ImportKind, readonly (readonly ImportField[])[]>> = {
  investment_entries: [
    ["symbol", "name"],
    ["amount", "unit_price"],
  ],
  investments: [],
  deposits: [],
};

/**
 * Headings banks and brokers use, besides Tego's own names for each field, without accents or capitals. They
 * only suggest a match: the person always sees it and can change it.
 */
export const USUAL_HEADINGS: Readonly<Record<ImportField, readonly string[]>> = {
  account: ["cuenta", "account", "account number", "nro. de cuenta", "numero de cuenta"],
  type: [
    "operacion",
    "movimiento",
    "tipo",
    "tipo de operacion",
    "type",
    "action",
    "transaction type",
    "side",
  ],
  product: ["producto", "product", "asset class", "security type", "tipo de activo", "clase"],
  date: ["fecha", "fecha de operacion", "date", "trade date", "run date", "transaction date"],
  symbol: ["simbolo", "ticker", "symbol", "codigo", "especie"],
  name: ["nombre", "descripcion", "instrumento", "name", "description", "security", "security name"],
  issuer: ["emisor", "entidad emisora", "issuer"],
  currency: ["moneda", "divisa", "currency"],
  quantity: ["cantidad", "unidades", "cuotapartes", "quantity", "qty", "shares", "units"],
  ratio: ["ratio", "proporcion", "split ratio"],
  amount: ["importe", "monto", "total", "monto bruto", "amount", "gross amount"],
  unit_price: ["precio", "precio unitario", "price", "unit price", "share price"],
  fee: ["comision", "comisiones", "fee", "fees", "commission"],
  cost: ["costo", "costo total", "cost", "cost basis", "total cost"],
  unit_cost: ["costo promedio", "precio promedio", "average cost", "average price", "avg cost"],
  price: ["precio", "precio actual", "ultimo precio", "price", "last price", "current price"],
  principal: ["capital", "monto", "importe", "principal", "amount"],
  annual_rate_percent: [
    "tasa",
    "tasa anual",
    "tasa nominal anual",
    "tna",
    "rate",
    "interest rate",
    "annual rate",
  ],
  start_date: ["fecha de inicio", "inicio", "fecha de emision", "start date", "issue date"],
  maturity_date: ["vencimiento", "fecha de vencimiento", "maturity", "maturity date"],
  coupon_frequency: ["pago de intereses", "frecuencia", "interest payment", "payment frequency"],
};

/** Words banks and brokers use for each thing that can happen. Only a suggestion, like the headings. */
export const USUAL_ENTRY_WORDS: Readonly<Record<(typeof ENTRY_WORDS)[number], readonly string[]>> = {
  buy: ["compra", "buy", "bought", "purchase", "c", "b"],
  sell: ["venta", "sell", "sold", "sale", "v", "s"],
  dividend: ["dividendo", "dividendos", "dividend", "dividends", "cash dividend"],
  fee: ["comision", "cargo", "fee", "commission", "charge"],
  split: ["split", "stock split"],
  ignore: [],
};
