// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal } from "@tego/core";
import { Card } from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../../env";
import { createCoverageRepository } from "../../../../../features/insurance-coverage/coverage-repository";
import { OwnCoverageForm } from "../../../../../features/own-coverage/components/own-coverage-form";
import { listOwnCoverageOptions } from "../../../../../features/own-coverage/own-coverage-options";
import { createOwnCoverageRepository } from "../../../../../features/own-coverage/own-coverage-repository";
import { OWN_COVERAGE_INSTRUMENT_TYPES } from "../../../../../features/own-coverage/own-coverage-schemas";
import { formatDecimal } from "../../../../../i18n/format-decimal";
import { Link, redirect } from "../../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../../i18n/routing";
import { getDatabase } from "../../../../../server/database";
import { getRequestTenantContext } from "../../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type EditOwnCoveragePageProps = { readonly params: Promise<{ ownCoverageId: string }> };

/** Corrects one of the household's own coverages. */
export default async function EditOwnCoveragePage({ params }: EditOwnCoveragePageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { tenantId } = context.value;
  const { ownCoverageId } = await params;
  const db = getDatabase();
  const stored = (await createOwnCoverageRepository(db).listOwnCoverages(tenantId)).find(
    ({ id }) => id === ownCoverageId,
  );
  if (stored === undefined) notFound();
  const t = await getTranslations();
  const number = (value: Decimal) =>
    formatDecimal(value, { locale: FORMAT_LOCALE_BY_LOCALE[locale], maximumFractionDigits: 10 });
  const options = await listOwnCoverageOptions(tenantId, createCoverageRepository(db), [stored]);
  const { version } = stored;
  return (
    <AppShell>
      <Link href="/coverage/own" className="text-meta text-brand-foreground underline underline-offset-4">
        {t("ownCoverage.backToList")}
      </Link>
      <header className="mt-3 flex flex-col gap-2">
        <h1 className="font-serif text-page-title font-bold">{t("ownCoverage.editTitle")}</h1>
        <p className="text-meta text-muted-foreground">{t("ownCoverage.editHint")}</p>
      </header>
      <Card className="mt-8">
        <OwnCoverageForm
          options={options}
          currencies={[...new Set([stored.currency, getServerEnv().DEFAULT_BASE_CURRENCY, "USD", "EUR"])]}
          products={OWN_COVERAGE_INSTRUMENT_TYPES.map((type) => ({
            type,
            label: t(`instrumentTypes.${type}`),
          }))}
          initial={{
            ownCoverageId: stored.id,
            name: stored.name,
            guarantor: stored.guarantorInstitutionId ?? (stored.guarantorName === undefined ? "" : "other"),
            guarantorName: stored.guarantorName ?? "",
            currency: stored.currency,
            limit: version.cap.type === "fixed" ? number(version.cap.amount.amount) : "",
            isUnlimited: version.cap.type === "unlimited",
            coveredPercent: number((version.coinsurance?.ratio ?? new Decimal(1)).times(100)),
            scope: version.scope,
            coversInterest: version.coveredBase === "principal_plus_accrued",
            instrumentTypes: version.coveredInstrumentTypes,
            effectiveFrom: stored.effectiveFrom,
            effectiveTo: stored.effectiveTo ?? "",
            note: stored.note ?? "",
            institutionIds: stored.institutionIds,
            accountIds: stored.accountIds,
          }}
        />
      </Card>
    </AppShell>
  );
}
