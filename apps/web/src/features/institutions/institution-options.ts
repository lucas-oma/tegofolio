// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { INSTITUTION_TYPES } from "@tego/core";
import { PACK_CATALOG } from "@tego/jurisdictions-loader/catalog";
import { getTranslations } from "next-intl/server";

import { type Locale } from "../../i18n/routing";
import { type VisibleInstitution } from "./institution-repository";

export type InstitutionOption = { readonly value: string; readonly label: string };

/** What a form needs to choose an institution, or to add one that isn't on the list. */
export type InstitutionChoices = {
  readonly institutions: readonly InstitutionOption[];
  readonly institutionTypes: readonly InstitutionOption[];
  readonly jurisdictions: readonly InstitutionOption[];
};

/** The household's institutions, and the types and countries of a new one, with labels in `locale`. */
export async function listInstitutionChoices(
  institutions: readonly VisibleInstitution[],
  locale: Locale,
): Promise<InstitutionChoices> {
  const t = await getTranslations({ locale });
  const countryNames = new Intl.DisplayNames([locale], { type: "region" });
  return {
    institutions: institutions.map(({ id, name, type }) => ({
      value: id,
      label: `${name} · ${t(`institutionTypes.${type}`)}`,
    })),
    institutionTypes: INSTITUTION_TYPES.map((type) => ({
      value: type,
      label: t(`institutionTypes.${type}`),
    })),
    jurisdictions: PACK_CATALOG.map(({ code }) => ({
      value: code,
      label: countryNames.of(code.toUpperCase()) ?? code,
    })),
  };
}
