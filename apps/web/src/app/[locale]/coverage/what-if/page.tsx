// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { buttonVariants, Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { GuideLink } from "../../../../features/guide/components/guide-link";
import { CoverageSources } from "../../../../features/insurance-coverage/components/coverage-sources";
import { FailureOutcomeCard } from "../../../../features/insurance-coverage/components/failure-outcome-card";
import { getHouseholdCoverage } from "../../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import {
  listFailureCandidates,
  simulateInstitutionFailure,
} from "../../../../features/insurance-coverage/failure-service";
import { OwnOnlyCard } from "../../../../features/own-coverage/components/own-only-card";
import { PrivateValue } from "../../../../features/privacy/private-value";
import { formatIsoDate } from "../../../../i18n/format-iso-date";
import { formatMoney } from "../../../../i18n/format-money";
import { Link, redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { toMessageKey } from "../../../../server/domain-error-mapping";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type WhatIfPageProps = { readonly searchParams: Promise<{ institution?: string | string[] }> };

/** "If this institution failed today, what would I get back, how and when?" (ADR-0027 §5). */
export default async function WhatIfPage({ searchParams }: WhatIfPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const coverage = await getHouseholdCoverage(
    context.value,
    createCoverageDependencies(getDatabase(), today),
  );
  if (!coverage.ok) {
    return (
      <AppShell>
        <p role="alert">{t(toMessageKey(coverage.error.code))}</p>
      </AppShell>
    );
  }
  const { institution } = await searchParams;
  const candidates = listFailureCandidates(coverage.value);
  const selectedKey = typeof institution === "string" ? institution : candidates[0]?.institutionKey;
  const simulation =
    selectedKey === undefined ? undefined : simulateInstitutionFailure(coverage.value, selectedKey);
  const nameOf = (positionId: string) => coverage.value.positions.get(positionId)?.instrument.name;
  const amount = (value: Money) => (
    <PrivateValue
      value={formatMoney(value, { locale: formatLocale })}
      className="font-semibold tabular-nums"
    />
  );
  const schemes = simulation?.outcomes.flatMap(({ applied }) => applied ?? []) ?? [];

  return (
    <AppShell>
      <Link href="/coverage" className="text-meta text-brand-foreground underline underline-offset-4">
        {t("whatIf.back")}
      </Link>
      <header className="mt-3 flex flex-col gap-2">
        <h1 className="font-serif text-page-title font-bold">{t("whatIf.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("whatIf.lead")}</p>
        <GuideLink topic="failures" />
      </header>

      {candidates.length === 0 ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t("coverage.empty")}</p>
        </Card>
      ) : (
        <nav aria-label={t("whatIf.choose")} className="mt-8 flex flex-wrap gap-2">
          {candidates.map(({ institutionKey, name }) => {
            const isSelected = institutionKey === selectedKey;
            return (
              <Link
                key={institutionKey}
                href={{ pathname: "/coverage/what-if", query: { institution: institutionKey } }}
                aria-current={isSelected ? "page" : undefined}
                className={buttonVariants({ variant: isSelected ? "primary" : "outline", size: "small" })}
              >
                {name}
              </Link>
            );
          })}
        </nav>
      )}

      {simulation === undefined ? (
        candidates.length === 0 ? null : (
          <p className="mt-8 text-muted-foreground">{t("whatIf.notFound")}</p>
        )
      ) : (
        <div className="mt-8 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">
            {simulation.resolution === undefined
              ? t("whatIf.ifFailed", { institution: simulation.name })
              : t("resolutions.failedOn", {
                  institution: simulation.name,
                  date: formatIsoDate(simulation.resolutionDate, {
                    locale: formatLocale,
                    dateStyle: "medium",
                  }),
                })}
          </h2>

          {simulation.undetermined.length === 0 ? null : (
            <Card className="flex flex-col gap-2 bg-uncovered-soft text-sm text-uncovered-foreground shadow-none">
              <p className="font-semibold">{t("whatIf.incomplete")}</p>
              <ul className="list-inside list-disc">
                {simulation.undetermined.map(({ positionId, instrument }) => (
                  <li key={positionId}>{instrument.name}</li>
                ))}
              </ul>
              <Link href="/coverage" className="underline underline-offset-4">
                {t("whatIf.complete")}
              </Link>
            </Card>
          )}

          {simulation.outcomes.map((outcome) => (
            <FailureOutcomeCard
              key={outcome.coverage.schemeId}
              outcome={outcome}
              resolutionDate={simulation.resolutionDate}
            />
          ))}

          {simulation.ownOnly.map((entry) => (
            <OwnOnlyCard key={`${entry.ownerName ?? ""}/${entry.total.currency}`} entry={entry} />
          ))}

          {simulation.secondaryMarket.length === 0 ? null : (
            <Card className="flex flex-col gap-2 text-sm">
              <h3 className="font-semibold">{t("whatIf.secondaryMarket")}</h3>
              <p className="text-muted-foreground">{t("whatIf.secondaryMarketDetail")}</p>
              <ul className="list-inside list-disc">
                {simulation.secondaryMarket.map(({ positionId, instrument }) => (
                  <li key={positionId}>{instrument.name}</li>
                ))}
              </ul>
            </Card>
          )}

          {[
            { key: "heldElsewhere" as const, holdings: simulation.heldElsewhere },
            { key: "debts" as const, holdings: simulation.debts },
          ].map(({ key, holdings }) =>
            holdings.length === 0 ? null : (
              <Card key={key} className="flex flex-col gap-2 text-sm">
                <h3 className="font-semibold">{t(`whatIf.${key}`)}</h3>
                <p className="text-muted-foreground">{t(`whatIf.${key}Detail`)}</p>
                <ul className="flex flex-col gap-1">
                  {holdings.map(({ positionId, value }) => (
                    <li key={positionId} className="flex items-baseline justify-between gap-4">
                      <span className="text-muted-foreground">{nameOf(positionId)}</span>
                      {amount(value)}
                    </li>
                  ))}
                </ul>
              </Card>
            ),
          )}

          <p className="text-meta text-muted-foreground">{t("whatIf.disclaimer")}</p>
          <Card className="flex flex-col gap-3 text-sm">
            <h3 className="font-semibold">{t("resolutions.realTitle")}</h3>
            <p className="text-muted-foreground">{t("resolutions.realLead")}</p>
            <div className="flex flex-wrap gap-2">
              {simulation.institutions.map(({ institutionId, name }) => (
                <Link
                  key={institutionId}
                  href={`/coverage/institutions/${institutionId}`}
                  className={buttonVariants({ variant: "outline", size: "small" })}
                >
                  {t("resolutions.open", { institution: name })}
                </Link>
              ))}
            </div>
          </Card>
          {schemes.length === 0 ? null : (
            <section className="mt-6 flex flex-col gap-4">
              <h2 className="font-serif text-insight font-medium">{t("coverage.sourcesTitle")}</h2>
              <CoverageSources schemes={schemes} />
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
