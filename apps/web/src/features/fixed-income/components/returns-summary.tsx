// SPDX-License-Identifier: AGPL-3.0-only
import { createRate } from "@tego/core";
import { Card } from "@tego/ui";
import { getTranslations } from "next-intl/server";

import { GlossaryTerm } from "../../../components/glossary/glossary-term";
import { formatPercent } from "../../../i18n/format-percent";
import { type CurrencyReturns } from "../returns-service";

type ReturnsSummaryProps = {
  readonly returns: readonly CurrencyReturns[];
  readonly formatLocale: string;
  /** Show the currency on each card (account and household views, which may hold several). */
  readonly showCurrency: boolean;
};

/** XIRR and TWR cards, one per currency; explains when there isn't enough data yet. */
export async function ReturnsSummary({ returns, formatLocale, showCurrency }: ReturnsSummaryProps) {
  const t = await getTranslations("deposits");
  const percent = (value: Parameters<typeof createRate>[0]) =>
    formatPercent(createRate(value), { locale: formatLocale, maximumFractionDigits: 2 });

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {returns.map((result) => (
        <Card key={result.currency} className="flex flex-col gap-3">
          {showCurrency ? (
            <span className="text-overline font-medium tracking-[0.06em] text-subtle-foreground uppercase">
              {t("returnsCurrency", { currency: result.currency })}
            </span>
          ) : null}
          <div className="flex flex-col gap-0.5">
            <span className="text-meta text-muted-foreground">
              <GlossaryTerm termKey="xirr" />
            </span>
            <span className="text-row-title font-semibold tabular-nums">
              {result.xirr.ok ? t("xirrValue", { rate: percent(result.xirr.value) }) : t("notEnoughData")}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-meta text-muted-foreground">
              <GlossaryTerm termKey="twr" />
            </span>
            <span className="tabular-nums">
              {!result.twr.ok
                ? t("notEnoughData")
                : result.twr.value.annualized === undefined
                  ? t("twrValue", { rate: percent(result.twr.value.cumulative) })
                  : t("twrValueAnnualized", {
                      rate: percent(result.twr.value.cumulative),
                      annualized: percent(result.twr.value.annualized),
                    })}
            </span>
          </div>
        </Card>
      ))}
    </div>
  );
}
