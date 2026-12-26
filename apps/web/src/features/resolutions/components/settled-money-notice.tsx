// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { sumSharesByCurrency } from "../settlement-repository";
import { type SettlementSummary } from "../settlement-service";

/** What the household confirmed for each failed institution: what it's owed and what paid its debts. */
export async function SettledMoneyNotice({
  settlements,
}: {
  readonly settlements: readonly SettlementSummary[];
}) {
  const locale = await getLocale();
  const t = await getTranslations("settlement");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const amounts = (values: readonly Money[]) => (
    <PrivateValue
      value={values.map((value) => formatMoney(value, { locale: formatLocale })).join(" + ")}
      className="font-semibold tabular-nums"
    />
  );
  return settlements.map((settlement) => (
    <Card key={settlement.settlementId} className="mt-2 flex flex-col gap-2 bg-surface text-sm shadow-none">
      <p className="font-semibold">
        {t("settledOn", {
          institution: settlement.institutionName,
          date: formatIsoDate(settlement.resolutionDate, { locale: formatLocale, dateStyle: "medium" }),
        })}
      </p>
      <dl className="flex flex-col gap-1">
        {(["insured", "netted", "claim"] as const).map((bucket) => {
          const values = sumSharesByCurrency(settlement.shares, bucket);
          return values.length === 0 ? null : (
            <div key={bucket} className="flex flex-wrap items-baseline justify-between gap-x-4">
              <dt>{t(`summary.${bucket}`)}</dt>
              <dd>{amounts(values)}</dd>
            </div>
          );
        })}
      </dl>
      {settlement.isFailureInForce ? null : <p className="text-uncovered-foreground">{t("notInForce")}</p>}
      <Link
        href={`/coverage/institutions/${settlement.institutionId}`}
        className="self-start underline underline-offset-4"
      >
        {t("open")}
      </Link>
    </Card>
  ));
}
