// SPDX-License-Identifier: AGPL-3.0-only
import { readFile } from "node:fs/promises";

import { err, ok, type Result } from "@tego/core";
import { parse } from "yaml";

import { camelizeKeys } from "./camelize-keys";

/**
 * Reads a YAML pack file (YAML 1.2, so dates stay strings and `yes`/`no` aren't booleans) and camelizes
 * its keys.
 *
 * Duplicate keys are rejected. So are aliases (`*name`): sharing a block between scheme versions would let
 * an edit to one version silently change another (ADR-0007).
 */
export async function readYamlPackFile(absolutePath: string): Promise<Result<unknown, string>> {
  let text: string;
  try {
    text = await readFile(absolutePath, "utf8");
  } catch {
    return err("File not found or unreadable");
  }
  return parseYamlPackText(text);
}

/** Parses YAML pack text with the same rules as {@link readYamlPackFile}. */
export function parseYamlPackText(text: string): Result<unknown, string> {
  try {
    return ok(camelizeKeys(parse(text, { version: "1.2", uniqueKeys: true, maxAliasCount: 0 })));
  } catch (error: unknown) {
    return err(error instanceof Error ? error.message : "Invalid YAML");
  }
}

/** Reads a JSON pack file (i18n catalogs). Keys are data and are not camelized. */
export async function readJsonPackFile(absolutePath: string): Promise<Result<unknown, string>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(absolutePath, "utf8"));
    return ok(parsed);
  } catch (error: unknown) {
    return err(error instanceof Error ? error.message : "Invalid JSON");
  }
}
