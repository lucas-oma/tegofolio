// SPDX-License-Identifier: AGPL-3.0-only
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../../env";
import { createCoverageRepository } from "../../../../../features/insurance-coverage/coverage-repository";
import { OwnCoverageForm } from "../../../../../features/own-coverage/components/own-coverage-form";
import { listOwnCoverageOptions } from "../../../../../features/own-coverage/own-coverage-options";
import {
  DEFAULT_OWN_COVERAGE_INSTRUMENT_TYPES,
  OWN_COVERAGE_INSTRUMENT_TYPES,
} from "../../../../../features/own-coverage/own-coverage-schemas";
import { Link, redirect } from "../../../../../i18n/navigation";
import { getBusinessDate } from "../../../../../server/business-date";
import { getDatabase } from "../../../../../server/database";
import { getRequestTenantContext } from "../../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** Adds coverage the household defines (ADR-0030 §2). */
export default async function NewOwnCoveragePage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations();
  const env = getServerEnv();
  const today = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const options = await listOwnCoverageOptions(
    context.value.tenantId,
    createCoverageRepository(getDatabase()),
  );
  return (
    <AppShell>
      <Link href="/coverage/own" className="text-meta text-brand-foreground underline underline-offset-4">
        {t("ownCoverage.backToList")}
      </Link>
      <h1 className="mt-3 font-serif text-page-title font-bold">{t("ownCoverage.newTitle")}</h1>
      <Card className="mt-8">
        {options.institutions.length === 0 ? (
          <p>{t("ownCoverage.needsAccount")}</p>
        ) : (
          <OwnCoverageForm
            options={options}
            currencies={[...new Set([env.DEFAULT_BASE_CURRENCY, "USD", "EUR"])]}
            products={OWN_COVERAGE_INSTRUMENT_TYPES.map((type) => ({
              type,
              label: t(`instrumentTypes.${type}`),
            }))}
            initial={{
              ownCoverageId: undefined,
              name: "",
              guarantor: "",
              guarantorName: "",
              currency: env.DEFAULT_BASE_CURRENCY,
              limit: "",
              isUnlimited: false,
              coveredPercent: "100",
              scope: "per_person_per_institution",
              coversInterest: true,
              instrumentTypes: DEFAULT_OWN_COVERAGE_INSTRUMENT_TYPES,
              effectiveFrom: today,
              effectiveTo: "",
              note: "",
              institutionIds: [],
              accountIds: [],
            }}
          />
        )}
      </Card>
    </AppShell>
  );
}
