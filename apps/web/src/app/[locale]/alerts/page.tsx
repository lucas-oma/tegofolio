// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, toPercent, type Rate } from "@tego/core";
import { Button, Card, Tray } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { markAlertsReadAction } from "../../../features/alerts/actions";
import { createAlertRepository } from "../../../features/alerts/alert-repository";
import { refreshAlerts } from "../../../features/alerts/alert-service";
import { AlertCard } from "../../../features/alerts/components/alert-card";
import { AlertThresholdsForm } from "../../../features/alerts/components/alert-thresholds-form";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import { formatDecimal } from "../../../i18n/format-decimal";
import { redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

const OPEN_LIMIT = 100;
const RESOLVED_LIMIT = 10;

/** Open alerts, the last ones resolved, and when to be alerted. */
export default async function AlertsPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations();
  const env = getServerEnv();
  const db = getDatabase();
  const { tenantId } = context.value;
  const alerts = createAlertRepository(db);
  const today = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (baseCurrency.ok) {
    await refreshAlerts(context.value, {
      ...createCoverageDependencies(db, today),
      alerts,
      baseCurrency: baseCurrency.value,
    });
  }
  const open = await alerts.listAlerts(tenantId, { isResolved: false, limit: OPEN_LIMIT });
  const resolved = await alerts.listAlerts(tenantId, { isResolved: true, limit: RESOLVED_LIMIT });
  const thresholds = await alerts.findThresholds(tenantId);
  const percent = (rate: Rate | undefined) =>
    rate === undefined
      ? ""
      : formatDecimal(toPercent(rate), {
          locale: FORMAT_LOCALE_BY_LOCALE[locale],
          maximumFractionDigits: 2,
        });

  return (
    <AppShell>
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-page-title font-bold">{t("alerts.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("alerts.lead")}</p>
        <GuideLink topic="alerts" />
      </header>

      {open.length === 0 ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t("alerts.empty")}</p>
        </Card>
      ) : (
        <div className="mt-8 flex flex-col gap-4">
          {open.some(({ isRead }) => !isRead) ? (
            <form action={markAlertsReadAction}>
              <Button type="submit" variant="outline" size="small">
                {t("alertSettings.markRead")}
              </Button>
            </form>
          ) : null}
          <Tray className="flex flex-col gap-2">
            {open.map((alert) => (
              <AlertCard key={alert.id} alert={alert} />
            ))}
          </Tray>
        </div>
      )}

      <section className="mt-10 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("alertSettings.title")}</h2>
        <AlertThresholdsForm
          concentrationPercent={percent(thresholds.concentration)}
          subordinatedPercent={percent(thresholds.subordinated)}
        />
      </section>

      {resolved.length === 0 ? null : (
        <section className="mt-10 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("alerts.resolvedTitle")}</h2>
          <Tray className="flex flex-col gap-2">
            {resolved.map((alert) => (
              <AlertCard key={alert.id} alert={alert} />
            ))}
          </Tray>
        </section>
      )}
    </AppShell>
  );
}
