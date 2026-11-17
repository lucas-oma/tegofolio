// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, StatusPill, Tray, type StatusPillProps } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { importDepositsAction } from "../actions";
import { type PreviewRow } from "../import-types";

const TONE_BY_STATUS: Record<PreviewRow["status"], NonNullable<StatusPillProps["tone"]>> = {
  ready: "neutral",
  imported: "gain",
  duplicate: "uncovered",
  error: "loss",
};

/** Upload a deposits CSV, review every row, then import the ones that are ready. */
export function DepositImport({
  maxCharacters,
  maxRows,
}: {
  readonly maxCharacters: number;
  readonly maxRows: number;
}) {
  const t = useTranslations("dataTransfer");
  const tErrors = useTranslations("errors");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const id = useId();
  const [text, setText] = useState("");
  const [isTooLarge, setIsTooLarge] = useState(false);
  const [state, action, isPending] = useActionState(importDepositsAction, null);

  const preview = state?.ok === true ? state.preview : undefined;
  const rows = preview?.kind === "rows" ? preview.rows : [];
  const readyCount = rows.filter(({ status }) => status === "ready").length;
  const statusLabel = (status: PreviewRow["status"]) =>
    status === "ready"
      ? t("rowReady")
      : status === "duplicate"
        ? t("rowDuplicate")
        : status === "error"
          ? t("rowError")
          : t("rowImported");

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-insight font-medium">{t("import")}</h2>
        <p className="text-meta text-muted-foreground">{t("importLead")}</p>
      </div>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="text" value={text} />
        <label htmlFor={`${id}-file`} className="flex flex-col gap-1.5 text-sm font-medium">
          {t("chooseFile")}
          <input
            id={`${id}-file`}
            type="file"
            accept=".csv,text/csv"
            className="text-sm file:mr-3 file:rounded-full file:border-0 file:bg-secondary file:px-4 file:py-2 file:font-semibold"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file === undefined) return;
              setIsTooLarge(file.size > maxCharacters * 4);
              void file.text().then(setText);
            }}
          />
        </label>
        {isTooLarge ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {t("fileTooLarge", { rows: maxRows })}
          </p>
        ) : null}
        <Button
          type="submit"
          name="intent"
          value="preview"
          variant="secondary"
          disabled={text === "" || isPending || isTooLarge}
          className="self-start"
        >
          {isPending ? tForms("saving") : t("preview")}
        </Button>

        {state?.ok === false ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {tErrors(state.code)}
          </p>
        ) : null}
        {preview?.kind === "unreadable" ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {t("unreadableFile")}
          </p>
        ) : null}
        {preview?.kind === "too_large" ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {t("fileTooLarge", { rows: preview.maxRows })}
          </p>
        ) : null}
        {preview?.kind === "missing_columns" ? (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {t("missingColumns", { columns: preview.columns.join(", ") })}
          </p>
        ) : null}

        {preview?.kind === "rows" ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-sm font-semibold">
              {state?.ok === true && state.committed
                ? t("imported", { count: preview.importedCount })
                : t("previewSummary", { rows: rows.length, ready: readyCount })}
            </p>
            <Tray className="flex flex-col gap-2">
              {rows.map((row) => (
                <Card key={row.line} className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold">
                      {row.name === "" ? t("rowLine", { line: row.line }) : row.name}
                    </span>
                    <span className="text-meta text-muted-foreground">
                      {row.accountName === ""
                        ? t("rowLine", { line: row.line })
                        : t("rowLineWithAccount", { line: row.line, account: row.accountName })}
                    </span>
                    {row.errors.length === 0 ? null : (
                      <ul className="mt-1 list-disc pl-5 text-meta text-loss-foreground">
                        {row.errors.map((error) => (
                          <li key={error}>{error}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <StatusPill tone={TONE_BY_STATUS[row.status]}>{statusLabel(row.status)}</StatusPill>
                </Card>
              ))}
            </Tray>
            {readyCount > 0 && !(state?.ok === true && state.committed) ? (
              <Button type="submit" name="intent" value="commit" disabled={isPending} className="self-start">
                {isPending ? tForms("saving") : t("confirm", { count: readyCount })}
              </Button>
            ) : null}
          </div>
        ) : null}
      </form>
    </Card>
  );
}
