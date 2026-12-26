// SPDX-License-Identifier: AGPL-3.0-only
import { COUNTRY_CODES } from "@tego/core";

/** A country's name in a language; its code if it has none. */
export function getCountryName(code: string, locale: string): string {
  return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
}

/** Every country, by name. */
export function listCountryOptions(
  locale: string,
): readonly { readonly value: string; readonly label: string }[] {
  return COUNTRY_CODES.map((value) => ({ value, label: getCountryName(value, locale) })).sort((a, b) =>
    a.label.localeCompare(b.label, locale),
  );
}
