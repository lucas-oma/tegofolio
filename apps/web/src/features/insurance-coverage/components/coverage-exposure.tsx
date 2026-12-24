// SPDX-License-Identifier: AGPL-3.0-only
import { isZeroMoney, type CurrencyCode, type Money, type Rate } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatMoney } from "../../../i18n/format-money";
import { formatPercent } from "../../../i18n/format-percent";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getDatabase } from "../../../server/database";
import { type TenantContext } from "../../../server/tenant-context";
import { createFxRateRepository } from "../../fx/fx-rate-repository";
import { PrivateValue } from "../../privacy/private-value";
import { type HouseholdCoverage } from "../coverage-service";
import { getExposureKey, getHouseholdExposure } from "../exposure-service";

type CoverageExposureProps = {
  readonly context: TenantContext;
  readonly coverage: HouseholdCoverage;
  readonly baseCurrency: CurrencyCode;
};

/** How much of net worth depends on each institution, with subordinated debt pointed out. */
export async function CoverageExposure({ context, coverage, baseCurrency }: CoverageExposureProps) {
  const locale = await getLocale();
  const t = await getTranslations("exposure");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const money = (value: Money) => formatMoney(value, { locale: formatLocale });
  const percent = (share: Rate) => formatPercent(share, { locale: formatLocale, maximumFractionDigits: 1 });
  const exposure = await getHouseholdExposure(context, coverage, {
    baseCurrency,
    fxRates: createFxRateRepository(getDatabase()),
  });
  const nameByKey = new Map(
    coverage.holdings.flatMap(({ issuer }) =>
      issuer === undefined ? [] : [[getExposureKey(issuer), issuer.name] as const],
    ),
  );
  const isValueMissing = coverage.undetermined.some(({ reason }) => reason === "missing_value");
  const missing = exposure.ok ? [] : exposure.error.details?.["currencies"];

  return (
    <section className="mt-10 flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-insight font-medium">{t("title")}</h2>
        <p className="text-meta text-muted-foreground">{t("lead")}</p>
      </div>
      <Card className="flex flex-col gap-4">
        {!exposure.ok || isValueMissing ? (
          <p className="text-sm text-muted-foreground">
            {exposure.ok
              ? t("missingValue")
              : t("missingRate", { currencies: Array.isArray(missing) ? missing.join(", ") : "" })}
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {exposure.value.institutions.map((institution) => (
                <li key={institution.institutionKey} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-4 text-sm">
                    <span className="font-medium">{nameByKey.get(institution.institutionKey)}</span>
                    <span className="flex items-baseline gap-3">
                      <PrivateValue
                        value={money(institution.total)}
                        className="text-muted-foreground tabular-nums"
                      />
                      {institution.shareOfNetWorth === undefined ? null : (
                        <span className="font-semibold tabular-nums">
                          {percent(institution.shareOfNetWorth)}
                        </span>
                      )}
                    </span>
                  </div>
                  {institution.shareOfNetWorth === undefined ? null : (
                    <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-neutral-data"
                        style={{
                          width: `${institution.shareOfNetWorth.times(100).clampedTo(0, 100).toFixed(1)}%`,
                        }}
                      />
                    </div>
                  )}
                  {isZeroMoney(institution.subordinated) ? null : (
                    <span className="flex items-baseline justify-between gap-4 text-meta text-uncovered-foreground">
                      {t("subordinatedHere")}
                      <PrivateValue value={money(institution.subordinated)} className="tabular-nums" />
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {exposure.value.uncovered.shareOfNetWorth === undefined ? (
              <p className="text-meta text-muted-foreground">{t("noShare")}</p>
            ) : (
              <p className="text-sm">
                {t("uncoveredShare", { share: percent(exposure.value.uncovered.shareOfNetWorth) })}
              </p>
            )}
            {exposure.value.subordinated.shareOfNetWorth === undefined ||
            isZeroMoney(exposure.value.subordinated.total) ? null : (
              <p className="text-sm">
                {t("subordinated", { share: percent(exposure.value.subordinated.shareOfNetWorth) })}
              </p>
            )}
          </>
        )}
      </Card>
    </section>
  );
}
