// SPDX-License-Identifier: AGPL-3.0-only
import { type IsoDate } from "@tego/core";
import { Card, Tray } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { type StageForHousehold } from "../payout-stage-service";
import { PayoutStageForm } from "./payout-stage-form";
import { RemovePayoutStageForm } from "./undo-entry-form";

type PayoutStagesProps = {
  readonly institutionId: string;
  readonly currency: string;
  readonly today: IsoDate;
  readonly stages: readonly StageForHousehold[];
};

/** How the authority said it will pay, and what each person should get in each stage. Only a guide. */
export async function PayoutStages({ institutionId, currency, today, stages }: PayoutStagesProps) {
  const locale = await getLocale();
  const t = await getTranslations("settlement.stages");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  return (
    <section className="mt-8 flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-insight font-medium">{t("title")}</h2>
        <p className="text-meta text-muted-foreground">{t("lead")}</p>
      </div>
      {stages.length === 0 ? null : (
        <Tray className="flex flex-col gap-2">
          {stages.map((stage) => (
            <Card key={stage.stageId} className="flex flex-col gap-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="text-row-title font-semibold">
                    {t("upTo", { amount: formatMoney(stage.cumulativeCeiling, { locale: formatLocale }) })}
                  </span>
                  <span className="text-meta text-muted-foreground">
                    {t(stage.isOfficial ? "official" : "own", {
                      date: formatIsoDate(stage.payableOn, { locale: formatLocale, dateStyle: "medium" }),
                    })}
                  </span>
                  {stage.maximumBalance === undefined ? null : (
                    <span className="text-meta text-muted-foreground">
                      {t("onlyUpTo", { amount: formatMoney(stage.maximumBalance, { locale: formatLocale }) })}
                    </span>
                  )}
                  {stage.debtTreatment === "ignored" ? null : (
                    <span className="text-meta text-muted-foreground">
                      {t(`debtTreatments.${stage.debtTreatment}`)}
                    </span>
                  )}
                  {stage.note === undefined ? null : (
                    <span className="text-meta text-muted-foreground">{stage.note}</span>
                  )}
                </div>
                {stage.isOfficial ? null : <RemovePayoutStageForm stageId={stage.stageId} />}
              </div>
              {stage.payouts.length === 0 ? null : (
                <dl className="flex flex-col gap-1">
                  {stage.payouts.map(({ householdMemberId, ownerName, amount }) => (
                    <div
                      key={householdMemberId}
                      className="flex flex-wrap items-baseline justify-between gap-x-4"
                    >
                      <dt className="text-muted-foreground">{t("payout", { name: ownerName })}</dt>
                      <dd className="font-semibold tabular-nums">
                        {amount === undefined ? (
                          t("unknown")
                        ) : (
                          <PrivateValue value={formatMoney(amount, { locale: formatLocale })} />
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Card>
          ))}
        </Tray>
      )}
      <Card>
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-brand-foreground">{t("add")}</summary>
          <PayoutStageForm institutionId={institutionId} currency={currency} today={today} />
        </details>
      </Card>
    </section>
  );
}
