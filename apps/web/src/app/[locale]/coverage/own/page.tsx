// SPDX-License-Identifier: AGPL-3.0-only
import { createRate, Decimal } from "@tego/core";
import { buttonVariants, Card, StatusPill, Tray } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { createCoverageRepository } from "../../../../features/insurance-coverage/coverage-repository";
import {
  EndOwnCoverageForm,
  RemoveOwnCoverageForm,
} from "../../../../features/own-coverage/components/own-coverage-controls";
import { listOwnCoverageOptions } from "../../../../features/own-coverage/own-coverage-options";
import {
  createOwnCoverageRepository,
  type StoredOwnCoverage,
} from "../../../../features/own-coverage/own-coverage-repository";
import { formatIsoDate } from "../../../../i18n/format-iso-date";
import { formatMoney } from "../../../../i18n/format-money";
import { formatPercent } from "../../../../i18n/format-percent";
import { Link, redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** Coverage the household defined itself, in the order it applies (ADR-0030). */
export default async function OwnCoveragePage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { tenantId } = context.value;
  const t = await getTranslations("ownCoverage");
  const tTypes = await getTranslations("instrumentTypes");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const stored = await createOwnCoverageRepository(db).listOwnCoverages(tenantId);
  const options = await listOwnCoverageOptions(tenantId, createCoverageRepository(db), stored);
  const institutionNames = new Map(options.institutions.map((entry) => [entry.institutionId, entry.name]));
  const accountNames = new Map(
    options.accounts.map(({ accountId, name, institutionName }) => [
      accountId,
      t("accountAt", { account: name, institution: institutionName }),
    ]),
  );
  const date = (value: StoredOwnCoverage["effectiveFrom"]) =>
    formatIsoDate(value, { locale: formatLocale, dateStyle: "medium" });
  const describe = (entry: StoredOwnCoverage): readonly string[] => {
    const { version, guarantorName, guarantorInstitutionId, effectiveFrom, effectiveTo } = entry;
    const guarantor = guarantorName ?? institutionNames.get(guarantorInstitutionId ?? "");
    const ratio = version.coinsurance?.ratio ?? new Decimal(1);
    return [
      ...(guarantor === undefined ? [] : [t("guaranteedBy", { name: guarantor })]),
      version.cap.type === "fixed"
        ? t("upTo", {
            amount: formatMoney(version.cap.amount, { locale: formatLocale }),
            scope: version.scope,
          })
        : t("noLimit"),
      ...(ratio.equals(1)
        ? []
        : [
            t("covers", {
              percent: formatPercent(createRate(ratio), { locale: formatLocale, maximumFractionDigits: 4 }),
            }),
          ]),
      ...(version.coveredBase === "principal_only" ? [t("withoutInterest")] : []),
      t("productList", { products: version.coveredInstrumentTypes.map((type) => tTypes(type)).join(", ") }),
      t("appliesAt", {
        places: [
          ...entry.institutionIds.flatMap((id) => institutionNames.get(id) ?? []),
          ...entry.accountIds.flatMap((id) => accountNames.get(id) ?? []),
        ].join(", "),
      }),
      effectiveTo === undefined
        ? t("since", { date: date(effectiveFrom) })
        : t("period", { from: date(effectiveFrom), to: date(effectiveTo) }),
      ...(entry.note === undefined ? [] : [entry.note]),
    ];
  };

  return (
    <AppShell>
      <Link href="/coverage" className="text-meta text-brand-foreground underline underline-offset-4">
        {t("back")}
      </Link>
      <header className="mt-3 flex flex-col gap-2">
        <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
        <p className="text-lead text-muted-foreground">{t("lead")}</p>
        <p className="text-meta text-muted-foreground">{t("unchecked")}</p>
      </header>
      {stored.length === 0 ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t(options.institutions.length === 0 ? "needsAccount" : "empty")}</p>
        </Card>
      ) : (
        <Tray className="mt-8 flex flex-col gap-2">
          {stored.length < 2 ? null : (
            <p className="px-2 py-1 text-meta text-muted-foreground">{t("order")}</p>
          )}
          {stored.map((entry) => {
            const hasEnded = entry.effectiveTo !== undefined && entry.effectiveTo < today;
            return (
              <Card key={entry.id} className="flex flex-col gap-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-row-title font-semibold">{entry.name}</h2>
                  {hasEnded || entry.effectiveFrom > today ? (
                    <StatusPill tone="neutral">{t(hasEnded ? "ended" : "notStarted")}</StatusPill>
                  ) : null}
                </div>
                <ul className="flex flex-col gap-1 text-muted-foreground">
                  {describe(entry).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
                  <Link
                    href={`/coverage/own/${entry.id}`}
                    className="text-sm font-medium text-brand-foreground"
                  >
                    {t("edit")}
                  </Link>
                  {hasEnded ? null : <EndOwnCoverageForm ownCoverageId={entry.id} today={today} />}
                  <RemoveOwnCoverageForm ownCoverageId={entry.id} />
                </div>
              </Card>
            );
          })}
        </Tray>
      )}
      {options.institutions.length === 0 ? null : (
        <Link href="/coverage/own/new" className={buttonVariants({ variant: "primary", className: "mt-6" })}>
          {t("add")}
        </Link>
      )}
    </AppShell>
  );
}
