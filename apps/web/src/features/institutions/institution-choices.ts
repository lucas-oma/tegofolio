// SPDX-License-Identifier: AGPL-3.0-only
export type InstitutionOption = { readonly value: string; readonly label: string };

/** What a form needs to choose an institution, or to add one that isn't on the list. */
export type InstitutionChoices = {
  readonly institutions: readonly InstitutionOption[];
  readonly institutionTypes: readonly InstitutionOption[];
  readonly jurisdictions: readonly InstitutionOption[];
};
