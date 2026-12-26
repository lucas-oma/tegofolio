// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { sumSettlement } from "../claim-payment-service";
import { type SettlementSummary } from "../settlement-service";

/** What the household confirmed for each failed institution: what it's still owed, received and paid its debts. */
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
  const totals = settlements.map((settlement) => {
    const { insuredLeft, received, netted, claimLeft, expected } = sumSettlement(settlement);
    return {
      settlement,
      rows: [
        ["insured", insuredLeft],
        ["received", received],
        ["netted", netted],
        ["claim", claimLeft],
        ["expected", expected ?? []],
      ] as const,
      isUncounted: claimLeft.length > 0 && expected === undefined,
    };
  });
  return totals.map(({ settlement, rows, isUncounted }) => (
    <Card key={settlement.settlementId} className="mt-2 flex flex-col gap-2 bg-surface text-sm shadow-none">
      <p className="font-semibold">
        {t("settledOn", {
          institution: settlement.institutionName,
          date: formatIsoDate(settlement.resolutionDate, { locale: formatLocale, dateStyle: "medium" }),
        })}
      </p>
      <dl className="flex flex-col gap-1">
        {rows.map(([bucket, values]) => {
          return values.length === 0 ? null : (
            <div key={bucket} className="flex flex-wrap items-baseline justify-between gap-x-4">
              <dt>{t(`summary.${bucket}`)}</dt>
              <dd>{amounts(values)}</dd>
            </div>
          );
        })}
      </dl>
      {isUncounted ? <p className="text-meta text-muted-foreground">{t("estimate.none")}</p> : null}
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
