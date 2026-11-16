// SPDX-License-Identifier: AGPL-3.0-only
import { access, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { err, ok, type Result } from "@tego/core";

import { loadJurisdictionPack, type JurisdictionPack } from "./load-jurisdiction-pack";
import { type PackIssue } from "./pack-issue";

/** `packages/jurisdictions/` in this repository. */
export const DEFAULT_PACKS_DIRECTORY = fileURLToPath(new URL("../../", import.meta.url));

/** Codes of every folder in `packsDirectory` that contains a `pack.yaml`, sorted. */
export async function listPackCodes(packsDirectory: string): Promise<string[]> {
  const entries = await readdir(packsDirectory, { withFileTypes: true });
  const codes: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      await access(path.join(packsDirectory, entry.name, "pack.yaml"));
      codes.push(entry.name);
    } catch {
      // Not a pack (e.g. the schema or loader package).
    }
  }
  return codes.sort();
}

/**
 * Loads the packs for `codes` (default: every pack found) and checks constraints that span packs, such as
 * parameter series ids, which must be unique globally.
 */
export async function loadJurisdictionRegistry(options: {
  readonly packsDirectory?: string;
  readonly codes?: readonly string[];
}): Promise<Result<readonly JurisdictionPack[], readonly PackIssue[]>> {
  const packsDirectory = options.packsDirectory ?? DEFAULT_PACKS_DIRECTORY;
  const codes = options.codes ?? (await listPackCodes(packsDirectory));
  const issues: PackIssue[] = [];
  const packs: JurisdictionPack[] = [];

  for (const code of codes) {
    const loaded = await loadJurisdictionPack({ packsDirectory, code });
    if (loaded.ok) {
      packs.push(loaded.value);
    } else {
      issues.push(...loaded.error);
    }
  }

  const seriesOwners = new Map<string, string>();
  for (const pack of packs) {
    for (const series of pack.parameterSeries) {
      const owner = seriesOwners.get(series.id);
      if (owner !== undefined) {
        issues.push({
          file: `${pack.manifest.code}/parameters/${series.id}.yaml`,
          path: "id",
          message: `Parameter series id "${series.id}" is already used by pack "${owner}"`,
        });
      }
      seriesOwners.set(series.id, pack.manifest.code);
    }
  }

  return issues.length > 0 ? err(issues) : ok(packs);
}
