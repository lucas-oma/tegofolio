// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, isZeroMoney, parseCurrencyCode, parseIsoDate, subtractMoney, type Money } from "@tego/core";
import { getProviderLabel } from "@tego/jurisdictions-loader/catalog";
import { buttonVariants, Card, Tray } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { SetRateForm } from "../../../features/fx/components/set-rate-form";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { CoverageExposure } from "../../../features/insurance-coverage/components/coverage-exposure";
import { CoverageInstitutionCard } from "../../../features/insurance-coverage/components/coverage-institution-card";
import { CoverageSources } from "../../../features/insurance-coverage/components/coverage-sources";
import { getHouseholdCoverage } from "../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import { OwnOnlyCard } from "../../../features/own-coverage/components/own-only-card";
import { PrivateValue } from "../../../features/privacy/private-value";
import { SettledMoneyNotice } from "../../../features/resolutions/components/settled-money-notice";
import { createResolutionRepository } from "../../../features/resolutions/resolution-repository";
import { createSettlementRepository } from "../../../features/resolutions/settlement-repository";
import { listSettlementSummaries } from "../../../features/resolutions/settlement-service";
import { formatDecimal } from "../../../i18n/format-decimal";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { toMessageKey } from "../../../server/domain-error-mapping";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** How much of the household's money deposit insurance covers, by institution and person, and why. */
export default async function CoveragePage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const result = await getHouseholdCoverage(context.value, createCoverageDependencies(getDatabase(), today));
  if (!result.ok) {
    return (
      <AppShell>
        <p role="alert">{t(toMessageKey(result.error.code))}</p>
      </AppShell>
    );
  }
  const coverage = result.value;
  const settlements = await listSettlementSummaries(context.value, {
    settlements: createSettlementRepository(getDatabase()),
    resolutions: createResolutionRepository(getDatabase()),
    asOf: today,
  });
  const baseCurrency = parseCurrencyCode(getServerEnv().DEFAULT_BASE_CURRENCY);
  const jurisdictionByScheme = new Map(
    coverage.schemes.map(({ scheme }) => [scheme.id, scheme.jurisdiction]),
  );
  const amount = (value: Money, className: string) => (
    <PrivateValue
      value={formatMoney(value, { locale: formatLocale })}
      className={`tabular-nums ${className}`}
    />
  );
  const isEmpty =
    settlements.length === 0 &&
    coverage.institutions.length === 0 &&
    coverage.undetermined.length === 0 &&
    coverage.outsideInstitutions.length === 0;

  return (
    <AppShell>
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-page-title font-bold">{t("coverage.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("coverage.lead")}</p>
        <GuideLink topic="coverage" />
        <p className="text-meta text-muted-foreground">
          {t("coverage.asOf", {
            date: formatIsoDate(coverage.asOf, { locale: formatLocale, dateStyle: "medium" }),
          })}
        </p>
      </header>

      {isEmpty ? (
        <Card className="mt-8 bg-brand-soft shadow-none">
          <p>{t("coverage.empty")}</p>
        </Card>
      ) : null}

      {coverage.totals.length === 0 ? null : (
        <section className="mt-8 flex flex-col gap-2">
          {coverage.totals.map((totals) => {
            const isCovered = totals.uncovered.amount.isZero();
            return (
              <p key={totals.total.currency} className="font-serif text-insight font-medium">
                {t.rich(isCovered ? "coverage.coveredInsight" : "coverage.uncoveredInsight", {
                  amount: () =>
                    isCovered
                      ? amount(totals.covered, "text-covered-foreground")
                      : amount(totals.uncovered, "text-uncovered-foreground"),
                })}
              </p>
            );
          })}
          {coverage.totals.map(({ uncovered, ownCovered }) =>
            isZeroMoney(ownCovered) ? null : (
              <p key={ownCovered.currency} className="text-lead text-muted-foreground">
                {t.rich("ownCoverage.insight", {
                  own: () => amount(ownCovered, "font-semibold"),
                  left: () => amount(subtractMoney(uncovered, ownCovered), "font-semibold"),
                })}
              </p>
            ),
          )}
        </section>
      )}

      {coverage.undetermined.length === 0 ? null : (
        <Card className="mt-8 flex flex-col gap-3 bg-uncovered-soft shadow-none">
          <h2 className="font-semibold text-uncovered-foreground">{t("coverage.undeterminedTitle")}</h2>
          <ul className="flex flex-col gap-1 text-sm text-uncovered-foreground">
            {coverage.undetermined.map(({ positionId, reason }) => {
              const position = coverage.positions.get(positionId);
              return position === undefined ? null : (
                <li key={`${positionId}/${reason}`} className="flex flex-wrap gap-x-3">
                  <Link href={`/accounts/${position.accountId}`} className="underline underline-offset-4">
                    {position.instrument.name}
                  </Link>
                  <span>{t(`coverage.undetermined.${reason}`)}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {coverage.ownUndetermined.length === 0 ? null : (
        <Card className="mt-8 flex flex-col gap-3 bg-uncovered-soft text-sm text-uncovered-foreground shadow-none">
          <p>{t("ownCoverage.undetermined")}</p>
          <ul className="list-inside list-disc">
            {coverage.ownUndetermined.map((positionId) => (
              <li key={positionId}>{coverage.positions.get(positionId)?.instrument.name}</li>
            ))}
          </ul>
        </Card>
      )}

      {coverage.missingRates.length === 0 ? null : (
        <Card className="mt-4">
          {coverage.missingRates.map(({ base, quote }) => (
            <SetRateForm key={`${base}/${quote}`} currency={base} baseCurrency={quote} today={today} />
          ))}
        </Card>
      )}

      {coverage.institutions.length === 0 ? null : (
        <Tray className="mt-8 flex flex-col gap-2">
          {coverage.institutions.map((institution) => (
            <CoverageInstitutionCard
              key={`${institution.schemeId}/${institution.institutionKey}`}
              institution={institution}
              jurisdictionCode={jurisdictionByScheme.get(institution.schemeId) ?? ""}
              positions={coverage.positions}
            />
          ))}
        </Tray>
      )}

      {coverage.ownOnly.length === 0 ? null : (
        <div className="mt-8 flex flex-col gap-2">
          {coverage.ownOnly.map((entry) => (
            <OwnOnlyCard
              key={`${entry.institutionKey}/${entry.ownerName ?? ""}/${entry.total.currency}`}
              entry={entry}
            />
          ))}
        </div>
      )}

      {isEmpty ? null : (
        <Link
          href="/coverage/own"
          className={buttonVariants({ variant: "outline", size: "small", className: "mt-4" })}
        >
          {t("ownCoverage.manage")}
        </Link>
      )}

      {settlements.length === 0 ? null : (
        <div className="mt-8 flex flex-col">
          <SettledMoneyNotice settlements={settlements} />
        </div>
      )}

      {coverage.outsideInstitutions.length === 0 ? null : (
        <Card className="mt-8 flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2 className="text-row-title font-semibold">{t("coverage.outsideTitle")}</h2>
            <span className="flex flex-col items-end">
              {coverage.outsideInstitutions.map((value) => (
                <span key={value.currency}>{amount(value, "font-semibold")}</span>
              ))}
            </span>
          </div>
          <p className="text-meta text-muted-foreground">{t("coverage.outsideHint")}</p>
        </Card>
      )}

      {baseCurrency.ok && coverage.institutions.length > 0 ? (
        <CoverageExposure context={context.value} coverage={coverage} baseCurrency={baseCurrency.value} />
      ) : null}

      {coverage.schemes.length === 0 ? null : (
        <section className="mt-10 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("coverage.sourcesTitle")}</h2>
          <p className="text-meta text-muted-foreground">{t("coverage.sourcesHint")}</p>
          {coverage.rates.map((rate) => {
            const date = parseIsoDate(rate.rateDate);
            return (
              <p key={rate.id} className="text-meta text-muted-foreground">
                {t("coverage.rateLine", {
                  base: rate.base,
                  quote: rate.quote,
                  rate: formatDecimal(new Decimal(rate.rate), { locale: formatLocale }),
                  date: date.ok
                    ? formatIsoDate(date.value, { locale: formatLocale, dateStyle: "medium" })
                    : rate.rateDate,
                  source:
                    rate.origin === "manual"
                      ? t("coverage.manualRate")
                      : (getProviderLabel({ providerId: rate.source, language: locale }) ?? rate.source),
                })}
              </p>
            );
          })}
          <CoverageSources schemes={coverage.schemes} />
        </section>
      )}
    </AppShell>
  );
}
