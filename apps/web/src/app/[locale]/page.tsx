// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, parseCurrencyCode } from "@tego/core";
import { Card, StatusPill, Tray } from "@tego/ui";
import { headers } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../components/shell/app-shell";
import { getServerEnv } from "../../env";
import { SignOutButton } from "../../features/auth/components/sign-out-button";
import { createHouseholdRepository } from "../../features/households/household-repository";
import { getCurrentHousehold } from "../../features/households/household-service";
import { PrivateValue } from "../../features/privacy/private-value";
import { formatMoney } from "../../i18n/format-money";
import { redirect } from "../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE, routing } from "../../i18n/routing";
import { getAuth } from "../../server/auth/get-auth";
import { getDatabase } from "../../server/database";
import { toMessageKey } from "../../server/domain-error-mapping";
import { resolveTenantContext } from "../../server/tenant-context";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const locale = await getLocale();
  const t = await getTranslations();
  const households = createHouseholdRepository(getDatabase());
  const context = await resolveTenantContext({ auth: getAuth(), households, headers: await headers() });

  if (!context.ok) {
    if (context.error.code === "unauthenticated") {
      redirect({ href: "/sign-in", locale });
    }
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <Card className="flex items-center justify-between gap-4">
          <p role="alert">{t(toMessageKey(context.error.code))}</p>
          <SignOutButton side="top" />
        </Card>
      </main>
    );
  }

  const household = await getCurrentHousehold(context.value, households);
  const baseCurrency = parseCurrencyCode(getServerEnv().DEFAULT_BASE_CURRENCY);
  const formatLocale = routing.locales.includes(locale) ? FORMAT_LOCALE_BY_LOCALE[locale] : locale;
  const netWorth = baseCurrency.ok
    ? formatMoney(createMoney("0", baseCurrency.value), { locale: formatLocale })
    : undefined;

  return (
    <AppShell>
      <header className="flex flex-col gap-3">
        {household.ok ? (
          <StatusPill tone="neutral" className="self-start">
            {t("home.household", { name: household.value.name })}
          </StatusPill>
        ) : null}
        <h1 className="font-serif text-page-title font-bold">{t("home.title")}</h1>
        <p className="text-lead text-muted-foreground">
          {t("home.greeting", { name: context.value.userName })}
        </p>
      </header>

      <section className="mt-10">
        <p className="text-overline font-medium tracking-[0.06em] text-subtle-foreground uppercase">
          {t("home.netWorthLabel")}
        </p>
        {netWorth === undefined ? null : (
          <PrivateValue value={netWorth} className="text-balance tabular-nums" />
        )}
      </section>

      <Tray className="mt-8">
        <Card className="bg-brand-soft shadow-none">
          <p>{t("home.emptyState")}</p>
        </Card>
      </Tray>
    </AppShell>
  );
}
