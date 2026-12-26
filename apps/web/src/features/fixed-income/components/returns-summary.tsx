// SPDX-License-Identifier: AGPL-3.0-only
import { createRate, type FixedIncomeReturns } from "@tego/core";
import { Card } from "@tego/ui";
import { getTranslations } from "next-intl/server";

import { GlossaryTerm } from "../../../components/glossary/glossary-term";
import { formatPercent } from "../../../i18n/format-percent";
import { type ConvertedReturns, type CurrencyReturns } from "../returns-service";

type ReturnsSummaryProps = {
  readonly returns: readonly CurrencyReturns[];
  /** All of them in the household's currency, when some are in another one. */
  readonly converted?: ConvertedReturns | undefined;
  readonly formatLocale: string;
  /** Show the currency on each card (account and household views, which may hold several). */
  readonly showCurrency: boolean;
};

/** XIRR and TWR cards, one per currency; explains when there isn't enough data yet. */
export async function ReturnsSummary({
  returns,
  converted,
  formatLocale,
  showCurrency,
}: ReturnsSummaryProps) {
  const t = await getTranslations("deposits");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {returns.map((result) => (
        <ReturnsCard
          key={result.currency}
          title={
            showCurrency || converted !== undefined
              ? t("returnsCurrency", { currency: result.currency })
              : undefined
          }
          returns={result}
          formatLocale={formatLocale}
        />
      ))}
      {converted === undefined ? null : (
        <ReturnsCard
          title={t("returnsConverted", { currency: converted.currency })}
          note={t(converted.returns === undefined ? "returnsMissingRate" : "returnsConvertedNote")}
          returns={converted.returns}
          formatLocale={formatLocale}
        />
      )}
    </div>
  );
}

async function ReturnsCard({
  title,
  note,
  returns,
  formatLocale,
}: {
  readonly title: string | undefined;
  readonly note?: string;
  readonly returns: FixedIncomeReturns | undefined;
  readonly formatLocale: string;
}) {
  const t = await getTranslations("deposits");
  const percent = (value: Parameters<typeof createRate>[0]) =>
    formatPercent(createRate(value), { locale: formatLocale, maximumFractionDigits: 2 });
  return (
    <Card className="flex flex-col gap-3">
      {title === undefined ? null : (
        <span className="text-overline font-medium tracking-[0.06em] text-subtle-foreground uppercase">
          {title}
        </span>
      )}
      {returns === undefined ? null : (
        <>
          <div className="flex flex-col gap-0.5">
            <span className="text-meta text-muted-foreground">
              <GlossaryTerm termKey="xirr" />
            </span>
            <span className="text-row-title font-semibold tabular-nums">
              {returns.xirr.ok ? t("xirrValue", { rate: percent(returns.xirr.value) }) : t("notEnoughData")}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-meta text-muted-foreground">
              <GlossaryTerm termKey="twr" />
            </span>
            <span className="tabular-nums">
              {!returns.twr.ok
                ? t("notEnoughData")
                : returns.twr.value.annualized === undefined
                  ? t("twrValue", { rate: percent(returns.twr.value.cumulative) })
                  : t("twrValueAnnualized", {
                      rate: percent(returns.twr.value.cumulative),
                      annualized: percent(returns.twr.value.annualized),
                    })}
            </span>
          </div>
        </>
      )}
      {note === undefined ? null : <p className="text-meta text-muted-foreground">{note}</p>}
    </Card>
  );
}
