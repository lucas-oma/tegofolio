// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Outcome of an operation that can fail in an expected way. Unexpected failures (bugs, broken
 * invariants) throw instead.
 */
export type Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** Wraps a successful value. */
export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

/** Wraps an expected failure. */
export function err<E>(error: E): { readonly ok: false; readonly error: E } {
  return { ok: false, error };
}
