// SPDX-License-Identifier: AGPL-3.0-only

/** A problem that makes a pack invalid. CI fails on any issue. */
export type PackIssue = {
  /** Path of the file, relative to the packs directory (e.g. `py/schemes/PY-FGD.yaml`). */
  readonly file: string;
  /** Location inside the file, as camelCase keys and array indexes (e.g. `versions.1.cap`). */
  readonly path: string;
  readonly message: string;
};

/** An unconfirmed value or missing source document. It's listed in `docs/verification.md`. */
export type VerificationItem = {
  readonly jurisdiction: string;
  readonly file: string;
  readonly path: string;
  readonly question: string;
};
