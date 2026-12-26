// SPDX-License-Identifier: AGPL-3.0-only
import { isZeroMoney, sumMoney, type IsoDate, type Money } from "@tego/core";
import { getSchemeLabel } from "@tego/jurisdictions-loader/catalog";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { GlossaryTerm } from "../../../components/glossary/glossary-term";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { type SchemeFailureOutcome } from "../failure-service";
import { DebtNettingWarning } from "./debt-netting-warning";

type FailureOutcomeCardProps = {
  readonly outcome: SchemeFailureOutcome;
  readonly resolutionDate: IsoDate;
};

/** What would happen to the money, step by step: the failure, the insurance, the debts and the claim. */
export async function FailureOutcomeCard({ outcome, resolutionDate }: FailureOutcomeCardProps) {
  const locale = await getLocale();
  const t = await getTranslations("whatIf");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const date = (value: IsoDate) => formatIsoDate(value, { locale: formatLocale, dateStyle: "medium" });
  const amount = (value: Money) => (
    <PrivateValue value={formatMoney(value, { locale: formatLocale })} className="tabular-nums" />
  );
  const { insured, netted, claim, insurance, applied, coverage } = outcome;
  const tOwn = await getTranslations("ownCoverage");
  const ownCovered = sumMoney(
    coverage.units.map(({ own }) => own.covered),
    claim.currency,
  );
  const isSelfGuaranteed = coverage.units.some(({ own }) =>
    own.lines.some(({ isGuaranteedByItself }) => isGuaranteedByItself),
  );
  const schemeName =
    applied === undefined
      ? undefined
      : (getSchemeLabel({
          jurisdictionCode: applied.scheme.jurisdiction,
          schemeId: applied.scheme.id,
          language: locale,
        })?.name ?? applied.scheme.name);
  const mechanism =
    insurance === undefined
      ? undefined
      : insurance.mechanisms.length > 1
        ? "either"
        : (insurance.mechanisms[0] ?? "cash_payout");
  const stepClass = "flex flex-col gap-1 border-l-2 pl-4";
  const rowClass = "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-semibold";

  return (
    <Card className="flex flex-col gap-6">
      {schemeName === undefined ? null : <p className="text-meta text-muted-foreground">{schemeName}</p>}
      <ol className="flex flex-col gap-6 text-sm">
        <li className={`${stepClass} border-border`}>
          <h3 className={rowClass}>
            {t("closes")}
            <span className="font-normal text-muted-foreground">{date(resolutionDate)}</span>
          </h3>
          <p className="text-muted-foreground">{t("closesDetail")}</p>
        </li>
        <li className={`${stepClass} ${insurance === undefined ? "border-uncovered" : "border-covered"}`}>
          <h3 className={rowClass}>
            {t("insured")}
            <span className={insurance === undefined ? undefined : "text-covered-foreground"}>
              {amount(insured)}
            </span>
          </h3>
          {insurance === undefined || mechanism === undefined ? (
            <p className="text-muted-foreground">
              {t(applied === undefined ? "noInsurance" : "nothingInsured")}
            </p>
          ) : (
            <>
              <p className="font-medium">
                {insurance.deadline === undefined
                  ? t("noDeadline")
                  : insurance.extendedDeadline === undefined
                    ? t("deadline", { date: date(insurance.deadline) })
                    : t("extendableDeadline", {
                        date: date(insurance.deadline),
                        extended: date(insurance.extendedDeadline),
                      })}
              </p>
              <p className="text-muted-foreground">{t(`mechanisms.${mechanism}`)}</p>
              <p className="text-muted-foreground">
                {t(`currencies.${insurance.currency}`, { currency: insured.currency })}
              </p>
              {insurance.ordering === undefined ? null : (
                <p className="text-muted-foreground">{t(`orderings.${insurance.ordering}`)}</p>
              )}
            </>
          )}
        </li>
        {isZeroMoney(netted) ? null : (
          <li className={`${stepClass} border-border`}>
            <h3 className={rowClass}>
              <GlossaryTerm termKey="netting" />
              {amount(netted)}
            </h3>
            <p className="text-muted-foreground">{t("nettedDetail")}</p>
          </li>
        )}
        {isZeroMoney(claim) ? null : (
          <li className={`${stepClass} border-uncovered`}>
            <h3 className={rowClass}>
              {t("claim")}
              <span className="text-uncovered-foreground">{amount(claim)}</span>
            </h3>
            <p className="text-muted-foreground">{t("claimDetail")}</p>
          </li>
        )}
        {isZeroMoney(ownCovered) ? null : (
          <li className={`${stepClass} border-border`}>
            <h3 className={rowClass}>
              {tOwn("whatIfTitle")}
              {amount(ownCovered)}
            </h3>
            <p className="text-muted-foreground">{tOwn("whatIfDetail")}</p>
            {isSelfGuaranteed ? <p className="text-uncovered-foreground">{tOwn("selfGuaranteed")}</p> : null}
            <p className="text-muted-foreground">{tOwn("unchecked")}</p>
          </li>
        )}
      </ol>
      {coverage.units.map((unit) => (
        <DebtNettingWarning
          key={`${unit.ownerId ?? ""}/${unit.accountId ?? ""}/${unit.ownershipCategory ?? ""}`}
          unit={unit}
        />
      ))}
      {coverage.units.length < 2 ? null : (
        <div className="flex flex-col gap-2 text-sm">
          <h3 className="font-semibold">{t("byPerson")}</h3>
          <ul className="flex flex-col gap-1">
            {coverage.units.map((unit) => (
              <li
                key={`${unit.ownerId ?? ""}/${unit.accountId ?? ""}/${unit.ownershipCategory ?? ""}`}
                className="flex items-baseline justify-between gap-4"
              >
                <span className="text-muted-foreground">{unit.ownerName ?? t("jointAccount")}</span>
                <PrivateValue
                  value={t("insuredOf", {
                    insured: formatMoney(unit.covered, { locale: formatLocale }),
                    total: formatMoney(unit.total, { locale: formatLocale }),
                  })}
                  className="text-right tabular-nums"
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
