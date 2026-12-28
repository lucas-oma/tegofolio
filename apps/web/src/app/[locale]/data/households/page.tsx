// SPDX-License-Identifier: AGPL-3.0-only
import { buttonVariants, Card, StatusPill } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { GuideLink } from "../../../../features/guide/components/guide-link";
import { LoadCopyForm } from "../../../../features/household-copy/components/load-copy-form";
import { DeleteHouseholdForm } from "../../../../features/households/components/delete-household-form";
import { OpenHouseholdForm } from "../../../../features/households/components/open-household-form";
import { MAX_HOUSEHOLDS } from "../../../../features/households/household-limits";
import { createHouseholdRepository } from "../../../../features/households/household-repository";
import { formatIsoDate } from "../../../../i18n/format-iso-date";
import { redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** The person's households: open one, download or load a full copy, delete one (ADR-0040 §4 and §5). */
export default async function HouseholdsPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations("households");
  const households = await createHouseholdRepository(getDatabase()).listHouseholds(context.value.userId);
  const tCopy = await getTranslations("householdCopy");
  const ownCount = households.filter(({ isExample }) => !isExample).length;
  const formatDay = (instant: Date) =>
    formatIsoDate(getBusinessDate({ now: instant, timeZone: getServerEnv().BUSINESS_TIME_ZONE }), {
      locale: FORMAT_LOCALE_BY_LOCALE[locale],
      dateStyle: "medium",
    });

  return (
    <AppShell>
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
        <p className="text-lead text-muted-foreground">{t("lead")}</p>
        <GuideLink topic="data" />
      </header>

      <section className="mt-10 flex flex-col gap-4">
        <ul className="flex flex-col gap-4">
          {households.map(({ tenantId, name, role, isExample, createdAt, lastOpenedAt }) => (
            <li key={tenantId}>
              <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="min-w-0 text-row-title font-semibold break-words">{name}</h2>
                  {isExample ? <StatusPill tone="neutral">{t("example")}</StatusPill> : null}
                </div>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted-foreground">
                  <li>{t("created", { date: formatDay(createdAt) })}</li>
                  {lastOpenedAt === null ? null : (
                    <li>{t("lastOpened", { date: formatDay(lastOpenedAt) })}</li>
                  )}
                </ul>
                {tenantId === context.value.tenantId ? (
                  <p className="text-sm font-medium">{t("isOpen")}</p>
                ) : null}
                <div className="flex flex-wrap items-start gap-3">
                  {tenantId === context.value.tenantId ? null : (
                    <OpenHouseholdForm id={tenantId} name={name} />
                  )}
                  <a
                    href={`/api/household-copies/${tenantId}`}
                    download
                    aria-label={tCopy("downloadNamed", { name })}
                    className={buttonVariants({ variant: "outline", size: "small" })}
                  >
                    {tCopy("download")}
                  </a>
                </div>
                {role === "owner" && !isExample && ownCount > 1 ? (
                  <DeleteHouseholdForm id={tenantId} name={name} />
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
        <p className="text-meta text-muted-foreground">{t("signInHint")}</p>
      </section>

      <section className="mt-10">
        {ownCount < MAX_HOUSEHOLDS ? (
          <LoadCopyForm />
        ) : (
          <p className="text-muted-foreground">{tCopy("full", { count: ownCount })}</p>
        )}
      </section>
    </AppShell>
  );
}
