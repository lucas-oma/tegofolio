// SPDX-License-Identifier: AGPL-3.0-only
import { defineRouting } from "next-intl/routing";

/** UI languages with a complete message catalog. Adding one only needs `messages/<locale>.json`. */
export const LOCALES = ["es", "en"] as const;

/** A supported UI language. */
export type Locale = (typeof LOCALES)[number];

/** Language used when the browser asks for one we don't have (ADR-0044). */
export const DEFAULT_LOCALE: Locale = "en";

/**
 * Regional variant used to format numbers, money and dates for each UI language, until users can pick
 * their own region. Paraguayan Spanish places the currency symbol first (`₲ 228.300.000`); English uses
 * US conventions (`₲228,300,000`, `Jan 15, 2027`).
 */
export const FORMAT_LOCALE_BY_LOCALE: Readonly<Record<Locale, string>> = { es: "es-PY", en: "en-US" };

/** Locale routing: the default language has no URL prefix; other languages use `/<locale>/…`. */
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "as-needed",
});
