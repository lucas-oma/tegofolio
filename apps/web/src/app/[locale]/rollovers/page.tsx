// SPDX-License-Identifier: AGPL-3.0-only
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createCalendarRepository } from "../../../features/fixed-income/calendar-repository";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import {
  RolloverCalculator,
  type RolloverCurrency,
} from "../../../features/projection/components/rollover-calculator";
import { describeRecentInflation } from "../../../features/projection/describe-inflation";
import { PROJECTION_YEARS } from "../../../features/projection/projection-data";
import { getRolloverStart } from "../../../features/projection/rollover-service";
import { formatPercent } from "../../../i18n/format-percent";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** What the household's deposits become if they're renewed again and again (ADR-0041 §3). */
export default async function RolloversPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const start = await getRolloverStart(context.value, {
    ...createCoverageDependencies(db, asOf),
    calendar: createCalendarRepository(db),
  });
  const t = await getTranslations("rollovers");
  const [first, ...others] = await Promise.all(
    start.currencies.map(async ({ currency, months, averageRate }): Promise<RolloverCurrency> => {
      const options = { locale: FORMAT_LOCALE_BY_LOCALE[locale], maximumFractionDigits: 2 };
      return {
        currency,
        months,
        rateFact:
          averageRate === undefined
            ? undefined
            : t("averageRate", { rate: formatPercent(averageRate, options), currency }),
        inflationFact: await describeRecentInflation(currency, asOf),
      };
    }),
  );

  return (
    <AppShell>
      <Link href="/calendar" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <header className="mt-4 mb-8 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
        <p className="text-lead text-muted-foreground">{t("lead")}</p>
        <GuideLink topic="planning" />
      </header>
      {start.leftOut.length === 0 ? null : (
        <Card className="mb-8 bg-uncovered-soft shadow-none">
          <p className="text-uncovered-foreground">{t("leftOut", { products: start.leftOut.join(", ") })}</p>
        </Card>
      )}
      {first === undefined ? (
        <Card className="bg-brand-soft shadow-none">
          <p>{t("empty")}</p>
        </Card>
      ) : (
        <RolloverCalculator currencies={[first, ...others]} years={PROJECTION_YEARS} />
      )}
    </AppShell>
  );
}
