// SPDX-License-Identifier: AGPL-3.0-only
import { type AppErrorCode } from "./domain-error-mapping";

/** What a server action returns to its form: success, or an error code the form translates. */
export type ActionResult =
  { readonly ok: true } | { readonly ok: false; readonly code: AppErrorCode | "invalid_amount" };

/** Initial state for `useActionState`. */
export const INITIAL_ACTION_RESULT: ActionResult | null = null;
