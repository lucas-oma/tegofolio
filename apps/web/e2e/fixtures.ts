// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Shared fixtures for browser tests. Every visible label comes from the message catalogs, and every
 * amount and date from the app's own formatters, so each test runs unchanged in every language
 * (one Playwright project per language and device).
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { test as base, type Page } from "@playwright/test";
import { createMoney, Decimal, parseCurrencyCode, parseIsoDate } from "@tego/core";
import { getInstrumentAliasLabel } from "@tego/jurisdictions-loader/catalog";
import { IntlMessageFormat } from "intl-messageformat";
import { type AbstractIntlMessages } from "next-intl";

import { formatDecimal } from "../src/i18n/format-decimal";
import { formatIsoDate } from "../src/i18n/format-iso-date";
import { formatMoney } from "../src/i18n/format-money";
import { formatYearMonth } from "../src/i18n/format-year-month";
import { FORMAT_LOCALE_BY_LOCALE, LOCALES, type Locale } from "../src/i18n/routing";

type Values = Record<string, string | number>;
/** Translates a message key of the catalog (any key; checked at run time by next-intl). */
export type Translate = (key: string, values?: Values) => string;

/** A message catalog: nested objects whose leaves are strings. */
function isMessages(value: unknown): value is AbstractIntlMessages {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).every((entry) => typeof entry === "string" || isMessages(entry))
  );
}

function loadMessages(locale: Locale): AbstractIntlMessages {
  const parsed: unknown = JSON.parse(
    readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"),
  );
  if (!isMessages(parsed)) throw new Error(`messages/${locale}.json isn't a message catalog`);
  return parsed;
}

/** The message at a dotted key (`deposits.statuses.paid`); throws if it doesn't exist, so a typo fails. */
function messageAt(messages: AbstractIntlMessages, key: string): string {
  let node: AbstractIntlMessages | string | undefined = messages;
  for (const part of key.split(".")) {
    node = typeof node === "object" ? node[part] : undefined;
  }
  if (typeof node !== "string") throw new Error(`Missing message "${key}"`);
  return node;
}

/**
 * A translator for `locale` with the same ICU formatter next-intl uses (plurals and selects included).
 * Keys are plain strings, since tests build some of them (e.g. column keys).
 */
export function translatorFor(locale: Locale): Translate {
  const messages = loadMessages(locale);
  return (key, values) => {
    const formatted = new IntlMessageFormat(messageAt(messages, key), locale).format(values);
    if (typeof formatted !== "string") throw new Error(`Message "${key}" has rich text; pass plain values`);
    return formatted;
  };
}

function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

/** Formatting helpers in the project's language. */
export type Formatters = {
  /** Money as the app shows it (`₲ 806.849` / `₲806,849`). */
  money(amount: string, currency: string, options?: { readonly isSigned?: boolean }): string;
  /** A number as a person types it in that language (`100.000.000`, `9,5` / `100,000,000`, `9.5`). */
  number(value: string): string;
  date(isoDate: string, style?: "medium" | "long"): string;
  /** `enero de 2027` / `January 2027`. */
  month(yearMonth: string): string;
  /** A jurisdiction pack's local product name in that language. */
  product(jurisdictionCode: string, aliasKey: string): string;
};

function formattersFor(locale: Locale): Formatters {
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  return {
    money(amount, currency, options = {}) {
      const code = parseCurrencyCode(currency);
      if (!code.ok) throw new Error(currency);
      return formatMoney(createMoney(amount, code.value), { locale: formatLocale, ...options });
    },
    number: (value) => formatDecimal(new Decimal(value), { locale: formatLocale, maximumFractionDigits: 10 }),
    date(isoDate, style = "medium") {
      const parsed = parseIsoDate(isoDate);
      if (!parsed.ok) throw new Error(isoDate);
      return formatIsoDate(parsed.value, { locale: formatLocale, dateStyle: style });
    },
    month: (yearMonth) => formatYearMonth(yearMonth, { locale: formatLocale }),
    product(jurisdictionCode, aliasKey) {
      const label = getInstrumentAliasLabel({ jurisdictionCode, aliasKey, language: locale });
      if (label === undefined) throw new Error(`${jurisdictionCode}/${aliasKey}`);
      return label;
    },
  };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Fixtures = {
  /** The project's UI language. */
  lang: Locale;
  t: Translate;
  fmt: Formatters;
  /**
   * A pattern for a plural message whose count isn't known in advance (e.g. depends on today's date):
   * matches the message with any count, in any of its plural forms.
   */
  matchCount: (key: string, values?: Values) => RegExp;
};

export const test = base.extend<Fixtures>({
  // Playwright requires the (empty) fixtures object as the first parameter.
  // eslint-disable-next-line no-empty-pattern
  lang: async ({}, use, testInfo) => {
    const lang: unknown = Reflect.get(testInfo.project.metadata, "lang");
    if (!isLocale(lang)) throw new Error(`Project ${testInfo.project.name} has no valid metadata.lang`);
    await use(lang);
  },
  t: async ({ lang }, use) => {
    await use(translatorFor(lang));
  },
  fmt: async ({ lang }, use) => {
    await use(formattersFor(lang));
  },
  matchCount: async ({ t }, use) => {
    await use((key, values = {}) => {
      const forms = [1, 7].map((count) =>
        escapeRegExp(t(key, { ...values, count })).replace(String(count), "\\d+"),
      );
      return new RegExp(forms.join("|"));
    });
  },
});

export { expect } from "@playwright/test";

/** Signs up a new person (unique email per project) and waits for their home page. */
export async function signUp(
  page: Page,
  t: Translate,
  options: { name: string; email: string },
): Promise<void> {
  await page.goto("sign-up");
  await page.getByLabel(t("auth.fields.name")).fill(options.name);
  await page.getByLabel(t("auth.fields.email")).fill(options.email);
  await page.getByLabel(t("auth.fields.password")).fill("correct horse battery staple");
  await page.getByRole("button", { name: t("auth.signUp.submit") }).click();
  await page.getByRole("heading", { name: t("home.title") }).waitFor();
}

/** Creates an account at an official institution of the PY pack (by default, the State's bank) and opens it. */
export async function createBankAccount(
  page: Page,
  t: Translate,
  accountName: string,
  institution: { readonly name: string; readonly type: string } = {
    name: "Banco Nacional de Fomento",
    type: "state_owned_bank",
  },
): Promise<void> {
  await page.getByRole("link", { name: t("accounts.add") }).click();
  await page
    .getByLabel(t("accounts.new.institution"))
    .selectOption({ label: `${institution.name} · ${t(`institutionTypes.${institution.type}`)}` });
  await page.getByLabel(t("accounts.new.name")).fill(accountName);
  await page.getByRole("button", { name: t("accounts.new.submit") }).click();
  await page.getByRole("heading", { name: accountName }).waitFor();
}

/** A unique email, even for copies of a test running at the same moment. */
export function uniqueEmail(prefix: string, projectName: string): string {
  return `${prefix}-${projectName}-${randomUUID()}@example.org`;
}
