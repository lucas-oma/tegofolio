// SPDX-License-Identifier: AGPL-3.0-only
import { type VerificationItem } from "./pack-issue";

/**
 * Walks raw (camelized) pack data and returns one item per `todoVerify` marker, with its location.
 * Raw data is used, rather than validated data, so the path matches the YAML file exactly.
 */
export function collectVerificationItems(options: {
  readonly jurisdiction: string;
  readonly file: string;
  readonly data: unknown;
}): VerificationItem[] {
  const items: VerificationItem[] = [];
  const visit = (value: unknown, path: readonly string[]): void => {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => {
        visit(entry, [...path, String(index)]);
      });
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, entry] of Object.entries(value)) {
      if (key === "todoVerify" && typeof entry === "string") {
        items.push({
          jurisdiction: options.jurisdiction,
          file: options.file,
          path: path.join("."),
          question: entry,
        });
      } else {
        visit(entry, [...path, key]);
      }
    }
  };
  visit(options.data, []);
  return items;
}

/** Returns every `document:` reference in raw pack data, for existence checks. */
export function collectDocumentReferences(
  data: unknown,
): { readonly path: string; readonly document: string }[] {
  const references: { path: string; document: string }[] = [];
  const visit = (value: unknown, path: readonly string[]): void => {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => {
        visit(entry, [...path, String(index)]);
      });
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, entry] of Object.entries(value)) {
      if (key === "document" && typeof entry === "string") {
        references.push({ path: [...path, key].join("."), document: entry });
      } else {
        visit(entry, [...path, key]);
      }
    }
  };
  visit(data, []);
  return references;
}
