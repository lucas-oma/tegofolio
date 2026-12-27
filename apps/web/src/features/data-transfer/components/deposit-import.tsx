// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";

import { importDepositsAction } from "../actions";
import { ImportProblem, PreviewRows } from "./import-preview";

/** Upload a deposits CSV, review every row, then import the ones that are ready. */
export function DepositImport({
  maxCharacters,
  maxRows,
}: {
  readonly maxCharacters: number;
  readonly maxRows: number;
}) {
  const t = useTranslations("dataTransfer");
  const tForms = useTranslations("forms");
  const locale = useLocale();
  const id = useId();
  const [text, setText] = useState("");
  const [isTooLarge, setIsTooLarge] = useState(false);
  const [state, action, isPending] = useActionState(importDepositsAction, null);

  const preview = state?.ok === true ? state.preview : undefined;
  const rows = preview?.kind === "rows" ? preview.rows : [];
  const readyCount = rows.filter(({ status }) => status === "ready").length;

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

        <ImportProblem state={state} />

        {preview?.kind === "rows" ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-sm font-semibold">
              {state?.ok === true && state.committed
                ? t("imported", { count: preview.importedCount })
                : t("previewSummary", { rows: rows.length, ready: readyCount })}
            </p>
            <PreviewRows rows={rows} />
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
