// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode } from "@tego/core";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createCalendarRepository } from "../../../features/fixed-income/calendar-repository";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import { ProjectionCalculator } from "../../../features/projection/components/projection-calculator";
import { ProjectionStartView } from "../../../features/projection/components/projection-start-view";
import { describeRecentInflation } from "../../../features/projection/describe-inflation";
import { PROJECTION_YEARS } from "../../../features/projection/projection-data";
import { getProjectionStart } from "../../../features/projection/projection-service";
import { Link, redirect } from "../../../i18n/navigation";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** Net worth in the years ahead, under what the person assumes (ADR-0041 §2). */
export default async function ProjectionPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const env = getServerEnv();
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) throw new Error("DEFAULT_BASE_CURRENCY isn't a currency");
  const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const start = await getProjectionStart(context.value, {
    ...createCoverageDependencies(db, asOf),
    calendar: createCalendarRepository(db),
    baseCurrency: baseCurrency.value,
  });
  const inflationFact = await describeRecentInflation(baseCurrency.value, asOf);
  const t = await getTranslations();

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 mb-8 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("projection.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("projection.lead")}</p>
        <Link
          href="/rollovers"
          className="self-start text-sm text-brand-foreground underline-offset-4 hover:underline"
        >
          {t("rollovers.view")}
        </Link>
        <Link
          href="/retirement"
          className="self-start text-sm text-brand-foreground underline-offset-4 hover:underline"
        >
          {t("retirement.view")}
        </Link>
        <GuideLink topic="planning" />
      </header>
      <ProjectionStartView start={start}>
        {(data) => (
          <ProjectionCalculator data={data} years={PROJECTION_YEARS} inflationFact={inflationFact} />
        )}
      </ProjectionStartView>
    </AppShell>
  );
}
