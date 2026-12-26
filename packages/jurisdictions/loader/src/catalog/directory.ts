// SPDX-License-Identifier: AGPL-3.0-only
/** `@tego/jurisdictions-loader/directory`: long lists of institutions to search, for the browser (ADR-0035). */
import { type InstitutionType } from "@tego/core";
import { institutionDirectorySchema } from "@tego/jurisdictions-schema";

import { DIRECTORY_LOADERS } from "./directory-catalog.generated";

export type DirectoryEntry = {
  readonly name: string;
  readonly place: string;
  readonly type: InstitutionType;
};

/** Whether a jurisdiction has a list to search. */
export function hasInstitutionDirectory(jurisdictionCode: string): boolean {
  return Object.hasOwn(DIRECTORY_LOADERS, jurisdictionCode);
}

/** Downloads a jurisdiction's list; empty when it has none. */
export async function loadInstitutionDirectory(jurisdictionCode: string): Promise<readonly DirectoryEntry[]> {
  const load = hasInstitutionDirectory(jurisdictionCode) ? DIRECTORY_LOADERS[jurisdictionCode] : undefined;
  return load === undefined ? [] : institutionDirectorySchema.parse((await load()).default).institutions;
}

/** A name that identifies the institution: many share theirs with another in a different place. */
export function getDirectoryEntryLabel({ name, place }: DirectoryEntry): string {
  return `${name} (${place})`;
}

/**
 * The first entries where every word of `query` starts a word of the name or the place, in the list's own
 * order. Case, accents and punctuation don't matter, so `us bank` finds "U.S. Bank".
 */
export function searchInstitutionDirectory(
  entries: readonly DirectoryEntry[],
  query: string,
  limit: number,
): readonly DirectoryEntry[] {
  const words = toWords(query);
  if (words.length === 0) return [];
  const found: DirectoryEntry[] = [];
  for (const entry of entries) {
    const candidates = toWords(getDirectoryEntryLabel(entry));
    if (!words.every((word) => candidates.some((candidate) => candidate.startsWith(word)))) continue;
    found.push(entry);
    if (found.length === limit) break;
  }
  return found;
}

function toWords(text: string): readonly string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f.'’]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");
}
