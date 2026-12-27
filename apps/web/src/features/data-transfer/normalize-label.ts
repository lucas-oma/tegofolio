// SPDX-License-Identifier: AGPL-3.0-only

/** Case-, accent- and spacing-insensitive form used to match headers and values. */
export function normalizeLabel(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
}
