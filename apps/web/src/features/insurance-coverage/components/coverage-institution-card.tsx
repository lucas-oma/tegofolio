// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { getOwnershipCategoryLabel, getSchemeLabel } from "@tego/jurisdictions-loader/catalog";
import { buttonVariants, Card, StatusPill } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { GlossaryTerm } from "../../../components/glossary/glossary-term";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { OwnCoveredLines } from "../../own-coverage/components/own-covered-lines";
import { PrivateValue } from "../../privacy/private-value";
import { type HouseholdCoverage, type InstitutionCoverage } from "../coverage-service";
import { CoverageGauge } from "./coverage-gauge";
import { DebtNettingWarning } from "./debt-netting-warning";

type CoverageInstitutionCardProps = {
  readonly institution: InstitutionCoverage;
  readonly jurisdictionCode: string;
  readonly positions: HouseholdCoverage["positions"];
};

/** Coverage at one institution: a gauge, the amounts and the reasons for each person. */
export async function CoverageInstitutionCard(props: CoverageInstitutionCardProps) {
  const { institution, jurisdictionCode, positions } = props;
  const locale = await getLocale();
  const t = await getTranslations("coverage");
  const tWhatIf = await getTranslations("whatIf");
  const tResolutions = await getTranslations("resolutions");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const money = (value: Money) => formatMoney(value, { locale: formatLocale });
  const amount = (value: Money) => <PrivateValue value={money(value)} className="tabular-nums" />;
  const schemeName = getSchemeLabel({
    jurisdictionCode,
    schemeId: institution.schemeId,
    language: locale,
  })?.shortName;

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-row-title font-semibold">{institution.name}</h3>
        {institution.isMember ? (
          <span className="text-meta text-muted-foreground">{schemeName ?? institution.schemeId}</span>
        ) : null}
      </div>
      {institution.resolution === undefined ? null : (
        <p className="rounded-md bg-uncovered-soft px-3 py-2 text-sm text-uncovered-foreground">
          {tResolutions("coverageNotice", {
            date: formatIsoDate(institution.resolution.resolutionDate, {
              locale: formatLocale,
              dateStyle: "medium",
            }),
          })}
        </p>
      )}
      {institution.isMember ? null : <p className="text-meta text-muted-foreground">{t("notMember")}</p>}
      {institution.units.map((unit) => {
        const isCovered = unit.uncovered.amount.isZero();
        const status = isCovered ? "covered" : unit.covered.amount.isZero() ? "uncovered" : "partlyCovered";
        const category =
          unit.ownershipCategory === null
            ? undefined
            : getOwnershipCategoryLabel({
                jurisdictionCode,
                categoryId: unit.ownershipCategory,
                language: locale,
              });
        const rows = [
          { key: "covered", label: t("covered"), value: unit.covered },
          { key: "netted", label: <GlossaryTerm termKey="netting" />, value: unit.netted },
          { key: "uncovered", label: t("uncovered"), value: unit.uncovered },
        ].filter(({ key, value }) => key !== "netted" || !value.amount.isZero());
        return (
          <div
            key={`${unit.ownerId ?? ""}/${unit.accountId ?? ""}/${unit.ownershipCategory ?? ""}`}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">
                {[unit.ownerName ?? t("jointAccount"), category].filter(Boolean).join(" · ")}
              </span>
              <StatusPill tone={isCovered ? "covered" : "uncovered"}>{t(status)}</StatusPill>
            </div>
            {institution.isMember ? (
              <CoverageGauge
                unit={unit}
                capLabel={
                  unit.cap.type === "limited"
                    ? t("cap", {
                        amount: formatMoney(unit.cap.amount, { locale: formatLocale, isCompact: true }),
                      })
                    : undefined
                }
              />
            ) : null}
            <dl className="flex flex-col gap-1 text-sm">
              {rows.map(({ key, label, value }) => (
                <div key={key} className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-semibold">{amount(value)}</dd>
                </div>
              ))}
              {institution.isMember ? (
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">
                    <GlossaryTerm termKey="coverageCap" />
                  </dt>
                  <dd className="tabular-nums">
                    {unit.cap.type === "limited" ? money(unit.cap.amount) : t("noCap")}
                  </dd>
                </div>
              ) : null}
            </dl>
            {unit.uncoveredByReason.length === 0 ? null : (
              <ul className="flex flex-col gap-1 rounded-md bg-uncovered-soft px-3 py-2 text-sm text-uncovered-foreground">
                {unit.uncoveredByReason.map(({ reason, amount: value }) => (
                  <li key={reason} className="flex items-baseline justify-between gap-4">
                    <span>{t(`reasons.${reason}`)}</span>
                    {amount(value)}
                  </li>
                ))}
              </ul>
            )}
            <OwnCoveredLines own={unit.own} />
            <DebtNettingWarning unit={unit} />
            {unit.isComplete ? null : <p className="text-meta text-muted-foreground">{t("incomplete")}</p>}
            {unit.isNettingOrderAssumed ? (
              <p className="text-meta text-muted-foreground">{t("nettingAssumed")}</p>
            ) : null}
            {unit.positions.length < 2 ? null : (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-brand-foreground">
                  {t("products")}
                </summary>
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {unit.positions.map((position) => (
                    <li key={position.positionId} className="flex items-baseline justify-between gap-4">
                      <span className="text-muted-foreground">
                        {positions.get(position.positionId)?.instrument.name}
                      </span>
                      <PrivateValue
                        value={t("coveredOf", {
                          covered: money(position.covered),
                          total: money(position.total),
                        })}
                        className="text-right tabular-nums"
                      />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      })}
      <Link
        href={{ pathname: "/coverage/what-if", query: { institution: institution.institutionKey } }}
        className={buttonVariants({ variant: "outline", size: "small", className: "self-start" })}
      >
        {tWhatIf("open")}
      </Link>
    </Card>
  );
}
