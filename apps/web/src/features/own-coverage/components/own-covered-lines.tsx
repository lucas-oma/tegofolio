// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { getLocale, getTranslations } from "next-intl/server";

import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { type OwnCovered } from "../../insurance-coverage/coverage-service";
import { PrivateValue } from "../../privacy/private-value";

/** What each of the household's own coverages takes, and what's left without any. Never shown as official. */
export async function OwnCoveredLines({ own }: { readonly own: OwnCovered }) {
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[await getLocale()];
  const t = await getTranslations("ownCoverage");
  if (own.lines.length === 0) return null;
  const amount = (value: Money) => (
    <PrivateValue
      value={formatMoney(value, { locale: formatLocale })}
      className="font-semibold tabular-nums"
    />
  );
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border px-3 py-2 text-sm">
      <dl className="flex flex-col gap-1">
        {own.lines.map(({ ownCoverageId, name, amount: value }) => (
          <div key={ownCoverageId} className="flex items-baseline justify-between gap-4">
            <dt>{t("coveredBy", { name })}</dt>
            <dd>{amount(value)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4">
          <dt>{t("leftover")}</dt>
          <dd>{amount(own.uncovered)}</dd>
        </div>
      </dl>
      {own.lines.some(({ isGuaranteedByItself }) => isGuaranteedByItself) ? (
        <p className="text-uncovered-foreground">{t("selfGuaranteed")}</p>
      ) : null}
      <p className="text-meta text-muted-foreground">{t("unchecked")}</p>
    </div>
  );
}
