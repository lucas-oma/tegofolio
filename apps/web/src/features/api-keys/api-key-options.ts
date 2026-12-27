// SPDX-License-Identifier: AGPL-3.0-only
/** Days a key can last; it always expires (ADR-0040 §1). */
export const API_KEY_LIFETIMES = [30, 90, 365] as const;
export const DEFAULT_API_KEY_LIFETIME = 90;

/** What a key can do. Only reading, unless the person chooses otherwise. */
export const API_KEY_ACCESSES = ["read", "read_write"] as const;
export type ApiKeyAccess = (typeof API_KEY_ACCESSES)[number];
