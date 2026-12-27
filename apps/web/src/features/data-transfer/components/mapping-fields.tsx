// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Input } from "@tego/ui";
import { useTranslations } from "next-intl";

import { type DateOrder, type DecimalSeparator } from "../file-values";
import { FIELDS_BY_KIND, READING_BY_FIELD, type ImportField, type ImportKind } from "../import-fields";
import {
  listWords,
  MAX_WORDS,
  suggestChoices,
  suggestFormats,
  type ImportChoices,
  type ImportMapping,
} from "../import-mapping";
import { normalizeLabel } from "../normalize-label";
import { listCells, type FileTable } from "../read-table";

type MappingFieldsProps = {
  readonly kind: ImportKind;
  readonly mapping: ImportMapping;
  readonly table: FileTable;
  readonly choices: ImportChoices;
  readonly onChange: (mapping: ImportMapping) => void;
  readonly dateOrders: readonly DateOrder[];
  readonly decimalSeparators: readonly DecimalSeparator[];
};

export const selectClass = "h-10 w-full min-w-0 rounded-md bg-input px-3 text-base text-foreground";
const labelClass = "flex min-w-0 flex-col gap-1.5 text-sm font-medium";
const hintClass = "text-meta font-normal text-muted-foreground";

const NOT_IN_FILE = "none";
const SAME_FOR_ALL = "fixed";
const COLUMN_PREFIX = "column:";

/** Fields whose meaning needs a few more words. */
const HINT_BY_FIELD = {
  amount: "amount",
  unit_price: "unit_price",
  ratio: "ratio",
  cost: "cost",
  unit_cost: "unit_cost",
  price: "price",
  annual_rate_percent: "annual_rate_percent",
  issuer: "issuer",
} as const satisfies Partial<Record<ImportField, string>>;
const hasHint = (field: ImportField): field is keyof typeof HINT_BY_FIELD => field in HINT_BY_FIELD;

const without = <Value,>(
  record: Readonly<Partial<Record<ImportField, Value>>>,
  field: ImportField,
): Partial<Record<ImportField, Value>> => {
  const { [field]: _removed, ...rest } = record;
  return rest;
};

/** What each column is, what its words mean, and how dates and numbers are written. */
export function MappingFields(props: MappingFieldsProps) {
  const { kind, mapping, table, choices, onChange } = props;
  const t = useTranslations("dataTransfer");
  const tMapped = useTranslations("dataTransfer.mapped");
  const fields = FIELDS_BY_KIND[kind];

  const chooseColumn = (field: ImportField, value: string) => {
    const heading = value.startsWith(COLUMN_PREFIX) ? value.slice(COLUMN_PREFIX.length) : undefined;
    const columns =
      heading === undefined ? without(mapping.columns, field) : { ...mapping.columns, [field]: heading };
    onChange({
      columns,
      fixed: value === SAME_FOR_ALL ? { ...mapping.fixed, [field]: "" } : without(mapping.fixed, field),
      choices:
        heading === undefined || READING_BY_FIELD[field] !== "choice"
          ? without(mapping.choices, field)
          : { ...mapping.choices, [field]: suggestChoices(field, listWords(table, heading), choices) },
      // Another column can change how dates and numbers are read, so it's worked out, or asked, again.
      ...suggestFormats(kind, columns, table),
    });
  };
  const chooseWord = (field: ImportField, word: string, value: string) => {
    onChange({
      ...mapping,
      choices: {
        ...mapping.choices,
        [field]: { ...mapping.choices[field], [normalizeLabel(word)]: value },
      },
    });
  };

  const optionsOf = (field: ImportField) =>
    choices[field]?.map(({ value, label }) => (
      <option key={value} value={value}>
        {label}
      </option>
    ));
  const placeholder = (
    <option value="" disabled>
      {tMapped("choose")}
    </option>
  );
  const usesReading = (reading: "date" | "number") =>
    fields.some(({ field }) => READING_BY_FIELD[field] === reading && mapping.columns[field] !== undefined);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {fields.map(({ field, canBeFixed }) => {
          const label = t(`columns.${field}`);
          const heading = mapping.columns[field];
          const fixed = mapping.fixed[field];
          const example =
            heading === undefined ? undefined : listCells(table, heading).find((cell) => cell !== "");
          return (
            <div key={field} className="flex min-w-0 flex-col gap-2">
              <label className={labelClass}>
                {label}
                <select
                  className={selectClass}
                  value={
                    heading !== undefined
                      ? `${COLUMN_PREFIX}${heading}`
                      : fixed !== undefined
                        ? SAME_FOR_ALL
                        : NOT_IN_FILE
                  }
                  onChange={(event) => {
                    chooseColumn(field, event.target.value);
                  }}
                >
                  <option value={NOT_IN_FILE}>{tMapped("notInFile")}</option>
                  {canBeFixed ? <option value={SAME_FOR_ALL}>{tMapped("sameForAll")}</option> : null}
                  {table.headings.map((option) => (
                    <option key={option} value={`${COLUMN_PREFIX}${option}`}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              {example === undefined ? null : (
                <small className={`${hintClass} truncate`}>{tMapped("example", { value: example })}</small>
              )}
              {hasHint(field) ? (
                <small className={hintClass}>{tMapped(`hints.${HINT_BY_FIELD[field]}`)}</small>
              ) : kind === "investments" && field === "date" ? (
                <small className={hintClass}>{tMapped("hints.since")}</small>
              ) : null}
              {fixed === undefined || heading !== undefined ? null : READING_BY_FIELD[field] === "date" ? (
                <Input
                  type="date"
                  aria-label={tMapped("valueFor", { field: label })}
                  value={fixed}
                  onChange={(event) => {
                    onChange({ ...mapping, fixed: { ...mapping.fixed, [field]: event.target.value } });
                  }}
                />
              ) : (
                <select
                  aria-label={tMapped("valueFor", { field: label })}
                  className={selectClass}
                  value={fixed}
                  onChange={(event) => {
                    onChange({ ...mapping, fixed: { ...mapping.fixed, [field]: event.target.value } });
                  }}
                >
                  {placeholder}
                  {optionsOf(field)}
                </select>
              )}
            </div>
          );
        })}
      </div>

      {fields.map(({ field }) => {
        const heading = mapping.columns[field];
        if (heading === undefined || READING_BY_FIELD[field] !== "choice") return null;
        const words = listWords(table, heading);
        const label = t(`columns.${field}`);
        if (words.length === 0) return null;
        if (words.length > MAX_WORDS) {
          return (
            <p
              key={field}
              role="alert"
              className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground"
            >
              {tMapped("tooManyWords", { field: label })}
            </p>
          );
        }
        const known = mapping.choices[field] ?? {};
        return (
          <fieldset key={field} className="flex min-w-0 flex-col gap-3">
            <legend className="mb-2 text-row-title font-semibold">
              {tMapped("wordsTitle", { field: label })}
            </legend>
            <div className="grid items-start gap-3 sm:grid-cols-2">
              {words.map((word) => {
                const key = normalizeLabel(word);
                return (
                  <label key={key} className={labelClass}>
                    <span className="truncate">{word}</span>
                    <select
                      aria-label={tMapped("wordLabel", { field: label, word })}
                      className={selectClass}
                      value={Object.hasOwn(known, key) ? known[key] : ""}
                      onChange={(event) => {
                        chooseWord(field, word, event.target.value);
                      }}
                    >
                      {placeholder}
                      {optionsOf(field)}
                    </select>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      <div className="grid items-start gap-4 sm:grid-cols-2">
        {usesReading("date") ? (
          <label className={labelClass}>
            {tMapped("dateOrder")}
            <select
              className={selectClass}
              value={mapping.dateOrder ?? ""}
              onChange={(event) => {
                const dateOrder = props.dateOrders.find((order) => order === event.target.value);
                onChange({ ...mapping, dateOrder });
              }}
            >
              {placeholder}
              {props.dateOrders.map((order) => (
                <option key={order} value={order}>
                  {tMapped(`dateOrders.${order}`)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {usesReading("number") ? (
          <label className={labelClass}>
            {tMapped("decimalSeparator")}
            <select
              className={selectClass}
              value={mapping.decimalSeparator ?? ""}
              onChange={(event) => {
                const decimalSeparator = props.decimalSeparators.find(
                  (separator) => separator === event.target.value,
                );
                onChange({ ...mapping, decimalSeparator });
              }}
            >
              {placeholder}
              {props.decimalSeparators.map((separator) => (
                <option key={separator} value={separator}>
                  {tMapped(`decimalSeparators.${separator === "," ? "comma" : "dot"}`)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
    </div>
  );
}
