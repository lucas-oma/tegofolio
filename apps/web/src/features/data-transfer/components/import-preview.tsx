// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Card, StatusPill, Tray, type StatusPillProps } from "@tego/ui";
import { useTranslations } from "next-intl";

import { type ImportActionState } from "../actions";
import { type PreviewRow } from "../import-types";

const TONE_BY_STATUS: Record<PreviewRow["status"], NonNullable<StatusPillProps["tone"]>> = {
  ready: "neutral",
  imported: "gain",
  duplicate: "uncovered",
  error: "loss",
};
const LABEL_BY_STATUS = {
  ready: "rowReady",
  imported: "rowImported",
  duplicate: "rowDuplicate",
  error: "rowError",
} as const satisfies Record<PreviewRow["status"], string>;

/** Why a file couldn't be read at all. */
export function ImportProblem({ state }: { readonly state: ImportActionState | null }) {
  const t = useTranslations("dataTransfer");
  const tErrors = useTranslations("errors");
  if (state === null) return null;
  const { preview } = state.ok ? state : { preview: undefined };
  const problem = !state.ok
    ? tErrors(state.code)
    : preview?.kind === "unreadable"
      ? t("unreadableFile")
      : preview?.kind === "too_large"
        ? t("fileTooLarge", { rows: preview.maxRows })
        : preview?.kind === "missing_columns"
          ? t("missingColumns", { columns: preview.columns.join(", ") })
          : undefined;
  return problem === undefined ? null : (
    <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
      {problem}
    </p>
  );
}

/** Every row of the file: what was read, and whether it can be imported. */
export function PreviewRows({ rows }: { readonly rows: readonly PreviewRow[] }) {
  const t = useTranslations("dataTransfer");
  return (
    <Tray className="flex flex-col gap-2">
      {rows.map((row) => (
        <Card key={row.line} className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-semibold">
              {row.name === "" ? t("rowLine", { line: row.line }) : row.name}
            </span>
            {row.details === undefined ? null : <span className="text-sm">{row.details}</span>}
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
          <StatusPill tone={TONE_BY_STATUS[row.status]}>{t(LABEL_BY_STATUS[row.status])}</StatusPill>
        </Card>
      ))}
    </Tray>
  );
}
