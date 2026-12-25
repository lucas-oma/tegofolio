// SPDX-License-Identifier: AGPL-3.0-only
import { findEffectiveStatusEvent } from "@tego/core";
import { findPackCatalogEntry } from "@tego/jurisdictions-loader/catalog";
import { Card, StatusPill, Tray } from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";

import { AppShell } from "../../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../../env";
import { createAccountRepository } from "../../../../../features/accounts/account-repository";
import { createBalanceRepository } from "../../../../../features/balances/balance-repository";
import { createInstitutionRepository } from "../../../../../features/institutions/institution-repository";
import { MarkStatusForm } from "../../../../../features/resolutions/components/mark-status-form";
import { RetractStatusForm } from "../../../../../features/resolutions/components/retract-status-form";
import { createResolutionRepository } from "../../../../../features/resolutions/resolution-repository";
import { formatIsoDate } from "../../../../../i18n/format-iso-date";
import { Link, redirect } from "../../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../../i18n/routing";
import { getBusinessDate } from "../../../../../server/business-date";
import { getDatabase } from "../../../../../server/database";
import { getRequestTenantContext } from "../../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type InstitutionPageProps = { readonly params: Promise<{ institutionId: string }> };

/** An institution's status for the household, its history, and a form to mark a failure (ADR-0028 §2). */
export default async function InstitutionPage({ params }: InstitutionPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { tenantId } = context.value;
  const institutionId = z.uuid().safeParse((await params).institutionId);
  if (!institutionId.success) notFound();
  const db = getDatabase();
  const institutions = await createInstitutionRepository(db).listVisible(tenantId);
  const institution = institutions.find(({ id }) => id === institutionId.data);
  if (institution === undefined) notFound();

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const env = getServerEnv();
  const today = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const records = await createResolutionRepository(db).listStatusRecords(tenantId, institution.id);
  const status = findEffectiveStatusEvent(records, today)?.status ?? "active";
  const quoteCurrency =
    findPackCatalogEntry(institution.jurisdictionCode)?.currency ?? env.DEFAULT_BASE_CURRENCY;
  const accountIds = new Set(
    (await createAccountRepository(db).listAccounts(tenantId))
      .filter((account) => account.institution?.id === institution.id)
      .map(({ id }) => id),
  );
  const positions = await createBalanceRepository(db).listPositionsWithLatestBalance(tenantId);
  const foreignCurrencies = [
    ...new Set(
      positions
        .filter(({ accountId }) => accountIds.has(accountId))
        .map(({ instrument }) => instrument.currency),
    ),
  ].filter((currency) => currency !== quoteCurrency);

  return (
    <AppShell>
      <Link href="/coverage" className="text-meta text-brand-foreground underline underline-offset-4">
        {t("whatIf.back")}
      </Link>
      <header className="mt-3 flex flex-col items-start gap-2">
        <h1 className="font-serif text-page-title font-bold">{institution.name}</h1>
        <StatusPill tone={status === "active" ? "covered" : "uncovered"}>
          {t(`institutionStatuses.${status}`)}
        </StatusPill>
      </header>

      {records.length === 0 ? null : (
        <section className="mt-8 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("resolutions.history")}</h2>
          <Tray className="flex flex-col gap-2">
            {[...records].reverse().map((record) => (
              <Card key={record.eventId} className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="text-row-title font-semibold">
                    {t(`institutionStatuses.${record.status}`)}
                  </span>
                  <span className="text-meta text-muted-foreground">
                    {t(record.isOfficial ? "resolutions.official" : "resolutions.own", {
                      date: formatIsoDate(record.effectiveDate, {
                        locale: formatLocale,
                        dateStyle: "medium",
                      }),
                    })}
                  </span>
                </div>
                {record.isOfficial ? null : <RetractStatusForm eventId={record.eventId} />}
              </Card>
            ))}
          </Tray>
        </section>
      )}

      <section className="mt-8 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-insight font-medium">{t("resolutions.form.title")}</h2>
          <p className="text-meta text-muted-foreground">{t("resolutions.form.lead")}</p>
        </div>
        <Card>
          <MarkStatusForm
            institutionId={institution.id}
            today={today}
            acquirers={institutions
              .filter(({ id }) => id !== institution.id)
              .map(({ id, name }) => ({ id, name }))}
            quoteCurrency={quoteCurrency}
            foreignCurrencies={foreignCurrencies}
          />
        </Card>
      </section>
    </AppShell>
  );
}
