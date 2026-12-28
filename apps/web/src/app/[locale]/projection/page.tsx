// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createCalendarRepository } from "../../../features/fixed-income/calendar-repository";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import { ProjectionCalculator } from "../../../features/projection/components/projection-calculator";
import { PROJECTION_YEARS } from "../../../features/projection/projection-data";
import { findRecentInflation, getProjectionStart } from "../../../features/projection/projection-service";
import { formatPercent } from "../../../i18n/format-percent";
import { formatYearMonth } from "../../../i18n/format-year-month";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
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
  const inflation = await findRecentInflation(baseCurrency.value, asOf);
  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 mb-8 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("projection.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("projection.lead")}</p>
      </header>
      {start.status === "empty" ? (
        <Card className="bg-brand-soft shadow-none">
          <p>{t("projection.empty")}</p>
        </Card>
      ) : start.status === "missing_fx_rate" ? (
        <Card className="flex flex-col items-start gap-2 bg-uncovered-soft shadow-none">
          <p className="text-uncovered-foreground">
            {t("projection.missingRate", { currencies: start.currencies.join(", ") })}
          </p>
          <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
            {t("projection.addRate")}
          </Link>
        </Card>
      ) : (
        <>
          {start.leftOut.length === 0 ? null : (
            <Card className="mb-8 bg-uncovered-soft shadow-none">
              <p className="text-uncovered-foreground">
                {t("projection.missingValue", { products: start.leftOut.join(", ") })}
              </p>
            </Card>
          )}
          <ProjectionCalculator
            data={start.data}
            years={PROJECTION_YEARS}
            inflationFact={
              inflation === undefined
                ? undefined
                : t("projection.inflationFact", {
                    month: formatYearMonth(inflation.lastMonth, { locale: formatLocale }),
                    rate: formatPercent(inflation.rate, { locale: formatLocale, maximumFractionDigits: 1 }),
                    publisher: inflation.publisher,
                  })
            }
          />
        </>
      )}
    </AppShell>
  );
}
