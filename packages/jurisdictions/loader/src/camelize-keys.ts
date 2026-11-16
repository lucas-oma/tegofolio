// SPDX-License-Identifier: AGPL-3.0-only

/** `payout_deadline_days` → `payoutDeadlineDays`. Already-camelCase keys are unchanged. */
export function toCamelCase(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase());
}

/**
 * Recursively converts object keys from the packs' `snake_case` YAML convention to the `camelCase` used
 * in TypeScript. Values (including enum values like `time_deposit`) are left untouched.
 */
export function camelizeKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(camelizeKeys);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [toCamelCase(key), camelizeKeys(entry)]),
    );
  }
  return value;
}
