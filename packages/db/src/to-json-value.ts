// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";

import { Decimal } from "@tego/core";

/** A value that JSON (and Postgres `jsonb`) can store losslessly. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/**
 * Converts validated domain data to JSON: decimals become strings (never floats), `undefined`
 * properties are dropped, and object keys are sorted so the output is canonical.
 *
 * @throws TypeError for values JSON can't represent (functions, symbols, non-finite numbers).
 */
export function toJsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(`Cannot store non-finite number ${value} as JSON`);
    return value;
  }
  if (Decimal.isDecimal(value)) return value.toString();
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]): [string, JsonValue] => [key, toJsonValue(entry)]);
    return Object.fromEntries(entries);
  }
  throw new TypeError(`Cannot store a ${typeof value} as JSON`);
}

/** SHA-256 (hex) of the canonical JSON of `value`. Equal data always gives the same hash. */
export function calculateJsonHash(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(toJsonValue(value)))
    .digest("hex");
}
