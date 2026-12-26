// SPDX-License-Identifier: AGPL-3.0-only
import { buttonVariants, Card } from "@tego/ui";
import { type Metadata } from "next";
import { unstable_cache as cacheAcrossRequests } from "next/cache";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";

import { LocaleSwitcher } from "../../../components/locale-switcher";
import { getServerEnv } from "../../../env";
import { loadCalculatorData } from "../../../features/coverage-calculator/calculator-repository";
import { CoverageCalculator } from "../../../features/coverage-calculator/components/coverage-calculator";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";

/** Message namespaces only this page's browser code needs, on top of the shared ones. */
const CALCULATOR_NAMESPACES = ["calculator", "coverage", "institutionSearch", "institutionTypes"] as const;
const CLIENT_NAMESPACES = [...CALCULATOR_NAMESPACES, "glossary", "localeSwitcher", "shell"] as const;

/** The same public data for every visitor, so many visits read the database once an hour at most. */
const findCalculatorData = cacheAcrossRequests(
  (...[jurisdictionCodes, asOf]: [readonly string[], Parameters<typeof loadCalculatorData>[1]["asOf"]]) =>
    loadCalculatorData(getDatabase(), { jurisdictionCodes, asOf }),
  ["coverage-calculator"],
  { revalidate: 3600 },
);

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("calculator");
  return { title: t("metaTitle"), description: t("metaDescription") };
}

/** Public: how much of what a visitor enters is covered, worked out in their browser (ADR-0034). */
export default async function CalculatorPage() {
  await connection(); // the settings are read when the page is opened, not when the app is built
  const env = getServerEnv();
  if (env.PUBLIC_CALCULATOR === "off") notFound();
  const locale = await getLocale();
  const t = await getTranslations("calculator");
  const messages = await getMessages();
  const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const data = await findCalculatorData(env.ENABLED_JURISDICTIONS, asOf);
  const countryNames = new Intl.DisplayNames([locale], { type: "region" });
  const countries = env.ENABLED_JURISDICTIONS.map((code) => ({
    value: code,
    label: countryNames.of(code.toUpperCase()) ?? code,
  }));
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:py-12">
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
        <p className="text-lead text-muted-foreground">{t("lead")}</p>
        <p className="text-sm font-medium">{t("privacy")}</p>
        <p className="text-meta text-muted-foreground">
          {t("asOf", {
            date: formatIsoDate(asOf, { locale: FORMAT_LOCALE_BY_LOCALE[locale], dateStyle: "medium" }),
          })}
        </p>
      </header>
      <NextIntlClientProvider
        messages={Object.fromEntries(CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]]))}
      >
        <CoverageCalculator data={data} countries={countries} asOf={asOf} />
      </NextIntlClientProvider>
      <Card className="flex flex-col items-start gap-3">
        <h2 className="text-row-title font-semibold">{t("accountTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("accountHint")}</p>
        <Link href="/sign-up" className={buttonVariants({ size: "small" })}>
          {t("createAccount")}
        </Link>
      </Card>
      <footer className="flex items-center justify-between gap-4">
        <GuideLink />
        <LocaleSwitcher />
      </footer>
    </main>
  );
}
