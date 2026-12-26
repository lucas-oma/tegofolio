// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { isZeroMoney, type Money } from "@tego/core";
import { getSchemeLabel } from "@tego/jurisdictions-loader/catalog";
import { Card, Tray } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";

import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { CoverageUnitDetails } from "../../insurance-coverage/components/coverage-unit-details";
import { PrivateValue } from "../../privacy/private-value";
import { type CalculatedCoverage } from "../calculate-coverage";

type CalculatorResultsProps = {
  readonly coverage: CalculatedCoverage;
  readonly getProductName: (lineId: string) => string | undefined;
};

/** How much is covered: the total first, then each institution, like the signed-in coverage page. */
export function CalculatorResults({ coverage, getProductName }: CalculatorResultsProps) {
  const locale = useLocale();
  const t = useTranslations("calculator");
  const tCoverage = useTranslations("coverage");
  const amount = (value: Money, className: string) => (
    <PrivateValue
      value={formatMoney(value, { locale: FORMAT_LOCALE_BY_LOCALE[locale] })}
      className={`tabular-nums ${className}`}
    />
  );
  return (
    <section aria-label={t("results")} className="flex flex-col gap-4">
      <div role="status" className="flex flex-col gap-2">
        {coverage.totals.map(({ total, covered, uncovered }) => {
          const isCovered = isZeroMoney(uncovered);
          return (
            <p key={total.currency} className="font-serif text-insight font-medium">
              {tCoverage.rich(isCovered ? "coveredInsight" : "uncoveredInsight", {
                amount: () =>
                  isCovered
                    ? amount(covered, "text-covered-foreground")
                    : amount(uncovered, "text-uncovered-foreground"),
              })}
            </p>
          );
        })}
      </div>
      {coverage.undetermined.length === 0 ? null : (
        <Card className="flex flex-col gap-3 bg-uncovered-soft text-uncovered-foreground shadow-none">
          <h3 className="font-semibold">{tCoverage("undeterminedTitle")}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {coverage.undetermined.map(({ lineId, reason }) => (
              <li key={`${lineId}/${reason}`} className="flex flex-wrap gap-x-3">
                <span className="font-medium">{getProductName(lineId)}</span>
                <span>{tCoverage(`undetermined.${reason}`)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {coverage.institutions.length === 0 ? null : (
        <Tray className="flex flex-col gap-2">
          {coverage.institutions.map((institution) => {
            const { institutionKey, jurisdictionCode, schemeId, isMember } = institution;
            const label = getSchemeLabel({ jurisdictionCode, schemeId, language: locale });
            return (
              <Card key={`${schemeId}/${institutionKey}`} className="flex flex-col gap-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="text-row-title font-semibold">{institution.name}</h3>
                  {isMember ? (
                    <span className="text-meta text-muted-foreground">{label?.shortName ?? schemeId}</span>
                  ) : null}
                </div>
                {isMember ? null : (
                  <p className="text-meta text-muted-foreground">{tCoverage("notMember")}</p>
                )}
                {institution.units.map((unit) => (
                  <CoverageUnitDetails
                    key={`${unit.ownerId ?? ""}/${unit.accountId ?? ""}/${unit.ownershipCategory ?? ""}`}
                    unit={unit}
                    ownerName={unit.ownerId === null ? undefined : t("you")}
                    jurisdictionCode={jurisdictionCode}
                    isMember={isMember}
                    getProductName={getProductName}
                  />
                ))}
              </Card>
            );
          })}
        </Tray>
      )}
    </section>
  );
}
