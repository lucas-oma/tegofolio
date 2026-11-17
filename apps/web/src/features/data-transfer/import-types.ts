// SPDX-License-Identifier: AGPL-3.0-only

/** A row's outcome, with errors already translated for display. */
export type PreviewRow = {
  readonly line: number;
  readonly name: string;
  readonly accountName: string;
  readonly status: "ready" | "duplicate" | "error" | "imported";
  readonly errors: readonly string[];
};

/** What reading a file found. */
export type ImportPreview =
  | { readonly kind: "unreadable" }
  | { readonly kind: "too_large"; readonly maxRows: number }
  | { readonly kind: "missing_columns"; readonly columns: readonly string[] }
  | { readonly kind: "rows"; readonly rows: readonly PreviewRow[]; readonly importedCount: number };
