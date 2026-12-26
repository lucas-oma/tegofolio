// SPDX-License-Identifier: AGPL-3.0-only
import { type SchemeVersion } from "@tego/core";
import { schemeVersionSchema } from "@tego/jurisdictions-schema";

import { toPackForm } from "./load-insurance-rules";
import { calculateJsonHash, toJsonValue, type JsonValue } from "./to-json-value";

type StoredRules = {
  readonly rules: unknown;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
};

/** The rules of a household's own coverage (ADR-0030), checked by the packs' own schema. */
export function parseHouseholdSchemeRules({ rules, effectiveFrom, effectiveTo }: StoredRules): SchemeVersion {
  return schemeVersionSchema.parse({
    ...toPackForm(rules),
    effectiveFrom,
    effectiveTo: effectiveTo ?? undefined,
  });
}

/** What to store for a version. It throws on rules that couldn't be read back. */
export function serializeHouseholdSchemeRules(version: SchemeVersion): {
  readonly rules: JsonValue;
  readonly rulesHash: string;
} {
  const { effectiveFrom, effectiveTo, ...rules } = version;
  const stored = { rules: toJsonValue(rules), rulesHash: calculateJsonHash(rules) };
  parseHouseholdSchemeRules({ ...stored, effectiveFrom, effectiveTo: effectiveTo ?? null });
  return stored;
}
