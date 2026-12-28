// SPDX-License-Identifier: AGPL-3.0-only
// Self-hosted fonts, all subsets: the guaraní sign (₲) lives in the latin-ext files (ADR-0011).
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/noto-serif-display/wght.css";
import "@fontsource/ibm-plex-mono/400.css";
import "../globals.css";

import { TooltipProvider } from "@tego/ui";
import { type Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { type ReactNode } from "react";

import { PrivacyProvider } from "../../features/privacy/privacy-provider";
import { ThemeProvider } from "../../features/theme/theme-provider";
import { routing } from "../../i18n/routing";

type LocaleLayoutProps = {
  readonly children: ReactNode;
};

export function generateStaticParams(): { locale: string }[] {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("title"), description: t("description") };
}

/** Message namespaces used by client components; the rest is rendered on the server and never shipped. */
const CLIENT_NAMESPACES = [
  "accounts",
  "alertSettings",
  "apiKeys",
  "assets",
  "auth",
  "balances",
  "calendar",
  "coverageDetails",
  "dataTransfer",
  "debts",
  "deposits",
  "errors",
  "example",
  "glossary",
  "forms",
  "goals",
  "householdCopy",
  "households",
  "investments",
  "institutionSearch",
  "institutionStatuses",
  "localeSwitcher",
  "netWorth",
  "owners",
  "ownCoverage",
  "products",
  "projection",
  "ranges",
  "resolutions",
  "contributions",
  "retirement",
  "retirementPlan",
  "rollovers",
  "settlement",
  "shell",
] as const;

export default async function LocaleLayout({ children }: LocaleLayoutProps) {
  const locale = await getLocale();
  const messages = await getMessages();
  const clientMessages = Object.fromEntries(
    CLIENT_NAMESPACES.map((namespace) => [namespace, messages[namespace]]),
  );
  return (
    // The theme class is set before hydration, so the server and client markup differ on purpose.
    <html lang={locale} suppressHydrationWarning>
      <body className="min-h-dvh">
        <NextIntlClientProvider messages={clientMessages}>
          <ThemeProvider>
            <PrivacyProvider>
              <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
            </PrivacyProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
