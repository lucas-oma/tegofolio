// SPDX-License-Identifier: AGPL-3.0-only
import { defineRouting } from "next-intl/routing";

/** UI languages with a complete message catalog. Adding one only needs `messages/<locale>.json`. */
export const LOCALES = ["es"] as const;

/** A supported UI language. */
export type Locale = (typeof LOCALES)[number];

/** Launch language. */
export const DEFAULT_LOCALE: Locale = "es";

/**
 * Regional variant used to format numbers, money and dates for each UI language, until users can pick
 * their own region. Paraguayan Spanish places the currency symbol first (`₲ 228.300.000`).
 */
export const FORMAT_LOCALE_BY_LOCALE: Readonly<Record<Locale, string>> = { es: "es-PY" };

/** Locale routing: the default language has no URL prefix; other languages use `/<locale>/…`. */
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "as-needed",
});
