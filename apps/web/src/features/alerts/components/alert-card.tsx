// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, createRate, parseCurrencyCode, parseIsoDate } from "@tego/core";
import { buttonVariants, Card, StatusPill } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatPercent } from "../../../i18n/format-percent";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { type StoredAlert } from "../alert-repository";

/** One alert: what happened, the figures behind it and where to look. */
export async function AlertCard({ alert }: { readonly alert: StoredAlert }) {
  const locale = await getLocale();
  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const { rule, details, resolvedOn } = alert;
  const currency = parseCurrencyCode(details.amount?.currency ?? "");
  const format = (figure: typeof details.amount) =>
    figure !== undefined && currency.ok
      ? formatMoney(createMoney(figure.amount, currency.value), { locale: formatLocale })
      : "";
  const amount = format(details.amount);
  const date = (value: string) => {
    const parsed = parseIsoDate(value);
    return parsed.ok ? formatIsoDate(parsed.value, { locale: formatLocale, dateStyle: "medium" }) : value;
  };
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-row-title font-semibold">
          {t(`alerts.rules.${rule}`, {
            institution: alert.institutionName ?? "",
            product: alert.positionName ?? "",
          })}
        </h3>
        {resolvedOn === null && !alert.isRead ? (
          <StatusPill tone="uncovered">{t("alerts.new")}</StatusPill>
        ) : null}
      </div>
      <p className="text-sm">
        {t.rich(`alerts.details.${rule}`, {
          person: alert.memberName ?? t("alerts.jointAccount"),
          share:
            details.share === undefined
              ? ""
              : formatPercent(createRate(details.share), { locale: formatLocale, maximumFractionDigits: 1 }),
          status: t(`institutionStatuses.${details.status ?? "active"}`),
          amount: () => <PrivateValue value={amount} className="font-semibold tabular-nums" />,
        })}
      </p>
      {details.ownCovered === undefined ? null : (
        <p className="text-sm text-muted-foreground">
          {t.rich("ownCoverage.alert", {
            amount: () => (
              <PrivateValue value={format(details.ownCovered)} className="font-semibold tabular-nums" />
            ),
          })}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-meta text-muted-foreground">
          {resolvedOn === null
            ? t("alerts.since", { date: date(alert.openedOn) })
            : t("alerts.resolvedOn", { date: date(resolvedOn) })}
        </span>
        {resolvedOn === null ? (
          <Link
            href={alert.positionId === null ? "/coverage" : `/positions/${alert.positionId}`}
            className={buttonVariants({ variant: "outline", size: "small" })}
          >
            {alert.positionId === null ? t("alerts.seeCoverage") : t("alerts.seeProduct")}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}
