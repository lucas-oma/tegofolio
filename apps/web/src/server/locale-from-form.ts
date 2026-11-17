// SPDX-License-Identifier: AGPL-3.0-only
import { hasLocale } from "next-intl";

import { FORMAT_LOCALE_BY_LOCALE, routing, type Locale } from "../i18n/routing";

/**
 * The UI language a form was submitted in. Server actions can't read the route's locale, so every form
 * sends it in a hidden `locale` field; unknown values fall back to the default language.
 */
export function getLocaleFromForm(formData: FormData): {
  readonly locale: Locale;
  readonly formatLocale: string;
} {
  const value = formData.get("locale");
  const locale =
    typeof value === "string" && hasLocale(routing.locales, value) ? value : routing.defaultLocale;
  return { locale, formatLocale: FORMAT_LOCALE_BY_LOCALE[locale] };
}
