// SPDX-License-Identifier: AGPL-3.0-only
/** Days a key can last; it always expires (ADR-0040 §1). */
export const API_KEY_LIFETIMES = [30, 90, 365] as const;
export const DEFAULT_API_KEY_LIFETIME = 90;
