// SPDX-License-Identifier: AGPL-3.0-only
import { parseIsoDate } from "@tego/core";
import { getSchemeLabel } from "@tego/jurisdictions-loader/catalog";
import { Card, StatusPill } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";

import { formatDecimal } from "../../../i18n/format-decimal";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { listUnverifiedRules, toAppliedSchemeKey, type AppliedScheme } from "../evaluate-scheme-group";

/** Every rule a scheme version can have, in the order shown. */
const RULES = [
  "cap",
  "scope",
  "debtNetting",
  "coveredBase",
  "jointAccounts",
  "coinsurance",
  "ownershipCategories",
  "subCaps",
  "globalLimits",
  "coveredInstrumentTypes",
  "excludedInstrumentTypes",
  "fullCoverageExceptions",
  "excludedParties",
  "memberInstitutionTypes",
  "memberOverrides",
  "aggregation",
  "capFxConversion",
  "payoutCurrency",
  "payoutDeadlineDays",
  "payoutDeadlineExtensionDays",
  "payoutOrdering",
  "resolutionMechanisms",
] as const;

type CoverageRulesInForce = Pick<AppliedScheme, "scheme" | "version" | "capParameter">;

/**
 * The rules applied and where each one comes from, flagging those not confirmed yet. Also used in the
 * browser by the public calculator.
 */
export function CoverageSources({ schemes }: { readonly schemes: readonly CoverageRulesInForce[] }) {
  const locale = useLocale();
  const t = useTranslations("coverage");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const date = (value: string) => {
    const parsed = parseIsoDate(value);
    return parsed.ok ? formatIsoDate(parsed.value, { locale: formatLocale, dateStyle: "medium" }) : value;
  };
  return schemes.map((applied) => {
    const { scheme, version, capParameter } = applied;
    const unverifiedCount = listUnverifiedRules(version.sources).length;
    const label = getSchemeLabel({
      jurisdictionCode: scheme.jurisdiction,
      schemeId: scheme.id,
      language: locale,
    });
    return (
      <Card key={toAppliedSchemeKey(applied)} className="flex flex-col gap-2">
        <h3 className="text-row-title font-semibold">{label?.name ?? scheme.name}</h3>
        <p className="text-meta text-muted-foreground">{t("law", { law: scheme.law })}</p>
        <p className="text-meta text-muted-foreground">
          {t("rulesSince", { date: date(version.effectiveFrom) })}
        </p>
        {version.cap.type === "parameter_multiple" && capParameter !== undefined ? (
          <p className="text-meta text-muted-foreground">
            {t("capFormula", {
              multiplier: formatDecimal(version.cap.multiplier, { locale: formatLocale }),
              value: formatMoney(capParameter.amount, { locale: formatLocale }),
              date: date(capParameter.effectiveFrom),
            })}
          </p>
        ) : null}
        {unverifiedCount === 0 ? null : (
          <p className="text-meta text-uncovered-foreground">
            {t("unconfirmedCount", { count: unverifiedCount })}
          </p>
        )}
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand-foreground">
            {t("showRules")}
          </summary>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {RULES.map((rule) => {
              const source = version.sources[rule];
              return source === undefined ? null : (
                <li key={rule} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <span>{t(`rules.${rule}`)}</span>
                  <span className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
                    {source.article}
                    {source.url === undefined ? null : (
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-4"
                        aria-label={`${t("viewSource")}: ${t(`rules.${rule}`)}`}
                      >
                        {t("viewSource")}
                      </a>
                    )}
                    {source.todoVerify === undefined ? null : (
                      <StatusPill tone="uncovered">{t("unconfirmed")}</StatusPill>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      </Card>
    );
  });
}
