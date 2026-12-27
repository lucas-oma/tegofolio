// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input, SegmentedControl } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { deleteImportTemplateAction, importMappedFileAction, saveImportTemplateAction } from "../actions";
import { type CsvRow } from "../csv";
import { DATE_ORDERS, DECIMAL_SEPARATORS } from "../file-values";
import {
  FIELDS_BY_KIND,
  IMPORT_KIND_OPTIONS,
  ONE_OF_BY_KIND,
  type ImportField,
  type ImportKind,
} from "../import-fields";
import {
  findUnansweredFields,
  MAX_WORDS,
  suggestMapping,
  type ImportChoices,
  type ImportMapping,
  type ImportTemplate,
} from "../import-mapping";
import {
  decodeCsv,
  findHeadingIndex,
  findMissingHeadings,
  guessHeadingIndex,
  labelHeadings,
  openTable,
  readTable,
} from "../read-table";
import { ImportProblem, PreviewRows } from "./import-preview";
import { MappingFields, selectClass } from "./mapping-fields";

type MappedImportProps = {
  readonly maxCharacters: number;
  readonly maxRows: number;
  readonly choicesByKind: Readonly<Record<ImportKind, ImportChoices>>;
  readonly templates: readonly ImportTemplate[];
};

type LoadedFile = { readonly text: string; readonly rows: readonly CsvRow[] };
type FileProblem = "unreadable" | "too_large";

const EMPTY_MAPPING: ImportMapping = { columns: {}, fixed: {}, choices: {} };
const NO_TEMPLATE = "";
/** Rows offered as the one with the headings. */
const HEADING_ROWS_OFFERED = 15;
const alertClass = "rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

const filterEntries = <Value,>(
  record: Readonly<Partial<Record<ImportField, Value>>>,
  keep: (field: ImportField, value: Value) => boolean,
): Partial<Record<ImportField, Value>> => {
  const kept: Partial<Record<ImportField, Value>> = {};
  for (const { field } of Object.values(FIELDS_BY_KIND).flat()) {
    const value = record[field];
    if (value !== undefined && keep(field, value)) kept[field] = value;
  }
  return kept;
};

/** A template as this file and household can use it: without missing columns, or accounts since deleted. */
function adaptTemplate(
  mapping: ImportMapping,
  headings: readonly string[],
  choices: ImportChoices,
): ImportMapping {
  const isOffered = (field: ImportField, value: string) =>
    choices[field]?.some((option) => option.value === value) ?? true;
  const words: Partial<Record<ImportField, Readonly<Record<string, string>>>> = {};
  for (const { field } of Object.values(FIELDS_BY_KIND).flat()) {
    const known = mapping.choices[field];
    if (known === undefined) continue;
    words[field] = Object.fromEntries(Object.entries(known).filter(([, value]) => isOffered(field, value)));
  }
  return {
    ...mapping,
    columns: filterEntries(
      mapping.columns,
      (_field, heading) => findMissingHeadings(headings, [heading]).length === 0,
    ),
    fixed: filterEntries(mapping.fixed, isOffered),
    choices: words,
  };
}

/** Imports the CSV of any bank or broker: what each column is, a preview, and a template for next time. */
export function MappedImport({ maxCharacters, maxRows, choicesByKind, templates }: MappedImportProps) {
  const t = useTranslations("dataTransfer");
  const tMapped = useTranslations("dataTransfer.mapped");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const id = useId();
  const [kind, setKind] = useState<ImportKind>("investment_entries");
  const [file, setFile] = useState<LoadedFile>();
  const [problem, setProblem] = useState<FileProblem>();
  const [headingIndex, setHeadingIndex] = useState(0);
  const [mapping, setMapping] = useState<ImportMapping>(EMPTY_MAPPING);
  const [templateId, setTemplateId] = useState(NO_TEMPLATE);
  const [previewed, setPreviewed] = useState<string>();
  const [state, action, isPending] = useActionState(importMappedFileAction, null);
  const [saveState, saveAction, isSaving] = useActionState(saveImportTemplateAction, null);
  const [deleteState, deleteAction, isDeleting] = useActionState(deleteImportTemplateAction, null);

  const choices = choicesByKind[kind];
  const template = templates.find((candidate) => candidate.id === templateId);

  /** Starts over from the headings of `index`, with a template or with what can be recognized. */
  const start = (
    rows: readonly CsvRow[],
    options: { kind: ImportKind; index?: number; template?: ImportTemplate | undefined },
  ) => {
    const saved = options.template;
    const index =
      options.index ??
      (saved === undefined ? undefined : findHeadingIndex(rows, Object.values(saved.mapping.columns))) ??
      guessHeadingIndex(rows);
    const table = openTable(rows, index);
    const nextChoices = choicesByKind[options.kind];
    const labels = Object.fromEntries(
      FIELDS_BY_KIND[options.kind].map(({ field }) => [field, t(`columns.${field}`)]),
    );
    setKind(options.kind);
    setHeadingIndex(index);
    setTemplateId(saved?.id ?? NO_TEMPLATE);
    setMapping(
      saved === undefined
        ? suggestMapping(options.kind, table, { choices: nextChoices, labels })
        : adaptTemplate(saved.mapping, table.headings, nextChoices),
    );
  };

  const load = async (chosen: File) => {
    setFile(undefined);
    setProblem(undefined);
    // Four bytes at most for each character.
    if (chosen.size > maxCharacters * 4) {
      setProblem("too_large");
      return;
    }
    const text = decodeCsv(new Uint8Array(await chosen.arrayBuffer()));
    const read = readTable(text);
    if (text.length > maxCharacters) setProblem("too_large");
    else if ("error" in read || read.rows.length === 0) setProblem("unreadable");
    else {
      setFile({ text, rows: read.rows });
      start(read.rows, { kind, template });
    }
  };

  const table = openTable(file?.rows ?? [], headingIndex);
  const unanswered = findUnansweredFields(kind, mapping, table);
  const hasTooManyWords = unanswered.some(({ words = [] }) => words.length > MAX_WORDS);
  const missingFromFile =
    template === undefined
      ? []
      : findMissingHeadings(table.headings, Object.values(template.mapping.columns));
  const used = new Set(Object.values(mapping.columns));
  const unused = table.headings.filter((heading) => !used.has(heading));
  const nameOf = (field: (typeof unanswered)[number]["field"]): string => {
    if (field === "date_order") return tMapped("dateOrder");
    if (field === "decimal_separator") return tMapped("decimalSeparator");
    const [first, second] = ONE_OF_BY_KIND[kind].find((fields) => fields[0] === field) ?? [field];
    return first === undefined || second === undefined
      ? t(`columns.${field}`)
      : tMapped("oneOf", { first: t(`columns.${first}`), second: t(`columns.${second}`) });
  };

  const sentMapping = JSON.stringify({
    ...mapping,
    fixed: filterEntries(mapping.fixed, (_field, value) => value !== ""),
  });
  // What was reviewed only counts while nothing changes.
  const request = `${kind}\n${sentMapping}\n${file?.text ?? ""}`;
  const isCurrent = previewed === request;
  const preview = isCurrent && state?.ok === true ? state.preview : undefined;
  const isCommitted = state?.ok === true && state.committed;
  const rows = preview?.kind === "rows" ? preview.rows : [];
  const readyCount = rows.filter(({ status }) => status === "ready").length;
  const ignoredCount = preview?.kind === "rows" ? (preview.ignoredCount ?? 0) : 0;

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">{tMapped("kindLabel")}</span>
          <SegmentedControl
            label={tMapped("kindLabel")}
            value={kind}
            onValueChange={(value) => {
              const next = IMPORT_KIND_OPTIONS.find((option) => option === value);
              if (next !== undefined) start(file?.rows ?? [], { kind: next });
            }}
            options={IMPORT_KIND_OPTIONS.map((value) => ({ value, label: tMapped(`kinds.${value}`) }))}
            className="self-start"
          />
          <small className="text-meta text-muted-foreground">{tMapped(`kindHints.${kind}`)}</small>
        </div>
        {templates.length === 0 ? null : (
          <div className="flex flex-wrap items-end gap-3">
            <label className={labelClass}>
              {tMapped("template")}
              <select
                className={selectClass}
                value={template?.id ?? NO_TEMPLATE}
                onChange={(event) => {
                  const chosen = templates.find((candidate) => candidate.id === event.target.value);
                  start(file?.rows ?? [], { kind: chosen?.kind ?? kind, template: chosen });
                }}
              >
                <option value={NO_TEMPLATE}>{tMapped("noTemplate")}</option>
                {templates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </label>
            {template === undefined ? null : (
              <form action={deleteAction}>
                <input type="hidden" name="templateId" value={template.id} />
                <Button type="submit" variant="outline" disabled={isDeleting}>
                  {tMapped("deleteTemplate")}
                </Button>
              </form>
            )}
          </div>
        )}
        <FormError state={deleteState} />
        <label htmlFor={`${id}-file`} className={labelClass}>
          {t("chooseFile")}
          <input
            id={`${id}-file`}
            type="file"
            accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values"
            className="text-sm file:mr-3 file:rounded-full file:border-0 file:bg-secondary file:px-4 file:py-2 file:font-semibold"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen !== undefined) void load(chosen);
            }}
          />
        </label>
        {problem === undefined ? null : (
          <p role="alert" className={alertClass}>
            {problem === "too_large" ? t("fileTooLarge", { rows: maxRows }) : t("unreadableFile")}
          </p>
        )}
      </Card>

      {file === undefined ? null : (
        <>
          <Card className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h2 className="font-serif text-insight font-medium">{tMapped("columnsTitle")}</h2>
              <p className="text-meta text-muted-foreground">{tMapped("columnsLead")}</p>
            </div>
            <label className={labelClass}>
              {tMapped("headingRow")}
              <select
                className={selectClass}
                value={headingIndex}
                onChange={(event) => {
                  start(file.rows, { kind, index: Number(event.target.value) });
                }}
              >
                {file.rows.slice(0, HEADING_ROWS_OFFERED).map(({ line, cells }, index) => (
                  <option key={line} value={index}>
                    {tMapped("headingRowOption", { line, headings: labelHeadings(cells).join(", ") })}
                  </option>
                ))}
              </select>
            </label>
            {missingFromFile.length === 0 ? null : (
              <p role="alert" className={alertClass}>
                {t("missingColumns", { columns: missingFromFile.join(", ") })}
              </p>
            )}
            <MappingFields
              kind={kind}
              mapping={mapping}
              table={table}
              choices={choices}
              onChange={setMapping}
              dateOrders={DATE_ORDERS}
              decimalSeparators={DECIMAL_SEPARATORS}
            />
            {unused.length === 0 ? null : (
              <p className="text-meta text-muted-foreground">
                {tMapped("unused", { columns: unused.join(", ") })}
              </p>
            )}
          </Card>

          <Card className="flex flex-col gap-4">
            {unanswered.length === 0 ? null : (
              <p className="text-sm">
                {tMapped("missing", { fields: unanswered.map(({ field }) => nameOf(field)).join(", ") })}
              </p>
            )}
            <form
              action={action}
              className="flex flex-col gap-4"
              onSubmit={() => {
                setPreviewed(request);
              }}
            >
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="kind" value={kind} />
              <input type="hidden" name="mapping" value={sentMapping} />
              <input type="hidden" name="text" value={file.text} />
              <Button
                type="submit"
                name="intent"
                value="preview"
                variant="secondary"
                disabled={isPending || unanswered.length > 0 || hasTooManyWords}
                className="self-start"
              >
                {isPending ? tForms("saving") : t("preview")}
              </Button>
              {isCurrent && !isPending ? <ImportProblem state={state} /> : null}
              {preview?.kind === "rows" ? (
                <>
                  <div role="status" className="flex flex-col gap-0.5 text-sm">
                    <p className="font-semibold">
                      {isCommitted
                        ? tMapped("imported", { count: preview.importedCount })
                        : t("previewSummary", { rows: rows.length + ignoredCount, ready: readyCount })}
                    </p>
                    {ignoredCount === 0 ? null : <p>{tMapped("ignored", { count: ignoredCount })}</p>}
                  </div>
                  <PreviewRows rows={rows} />
                  {readyCount === 0 || isCommitted ? null : (
                    <Button
                      type="submit"
                      name="intent"
                      value="commit"
                      disabled={isPending}
                      className="self-start"
                    >
                      {isPending ? tForms("saving") : tMapped("confirm", { count: readyCount })}
                    </Button>
                  )}
                </>
              ) : null}
            </form>
          </Card>

          <Card>
            <form action={saveAction} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="font-serif text-insight font-medium">{tMapped("saveTitle")}</h2>
                <p className="text-meta text-muted-foreground">{tMapped("saveLead")}</p>
              </div>
              <input type="hidden" name="kind" value={kind} />
              <input type="hidden" name="mapping" value={sentMapping} />
              <label className={labelClass}>
                {tMapped("templateName")}
                <Input
                  name="name"
                  required
                  maxLength={80}
                  defaultValue={template?.name}
                  placeholder={tMapped("templateNamePlaceholder")}
                />
              </label>
              <FormError state={saveState} />
              {saveState?.ok === true && !isSaving ? (
                <p role="status" className="text-sm">
                  {tMapped("saved")}
                </p>
              ) : null}
              <Button
                type="submit"
                variant="outline"
                disabled={isSaving || unanswered.length > 0}
                className="self-start"
              >
                {isSaving ? tForms("saving") : tMapped("save")}
              </Button>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
