// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { getOwnershipCategoryLabel } from "@tego/jurisdictions-loader/catalog";
import { StatusPill } from "@tego/ui";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode } from "react";

import { GlossaryTerm } from "../../../components/glossary/glossary-term";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { PrivateValue } from "../../privacy/private-value";
import { type EvaluatedUnit } from "../evaluate-scheme-group";
import { CoverageGauge } from "./coverage-gauge";
import { DebtNettingWarning } from "./debt-netting-warning";

type CoverageUnitDetailsProps = {
  readonly unit: EvaluatedUnit;
  /** Absent for a joint account the scheme covers as a whole. */
  readonly ownerName: string | undefined;
  readonly jurisdictionCode: string;
  readonly isMember: boolean;
  readonly getProductName: (positionId: string) => string | undefined;
  /** Shown after the reasons, e.g. what the household's own coverage takes. */
  readonly children?: ReactNode;
};

/** One person's coverage at an institution. Also used in the browser by the public calculator. */
export function CoverageUnitDetails(props: CoverageUnitDetailsProps) {
  const { unit, ownerName, jurisdictionCode, isMember, getProductName, children } = props;
  const locale = useLocale();
  const t = useTranslations("coverage");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const money = (value: Money) => formatMoney(value, { locale: formatLocale });
  const amount = (value: Money) => <PrivateValue value={money(value)} className="tabular-nums" />;
  const isCovered = unit.uncovered.amount.isZero();
  const status = isCovered ? "covered" : unit.covered.amount.isZero() ? "uncovered" : "partlyCovered";
  const category =
    unit.ownershipCategory === null
      ? undefined
      : getOwnershipCategoryLabel({
          jurisdictionCode,
          categoryId: unit.ownershipCategory,
          language: locale,
        });
  const rows = [
    { key: "covered", label: t("covered"), value: unit.covered },
    { key: "netted", label: <GlossaryTerm termKey="netting" />, value: unit.netted },
    { key: "uncovered", label: t("uncovered"), value: unit.uncovered },
  ].filter(({ key, value }) => key !== "netted" || !value.amount.isZero());
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {[ownerName ?? t("jointAccount"), category].filter(Boolean).join(" · ")}
        </span>
        <StatusPill tone={isCovered ? "covered" : "uncovered"}>{t(status)}</StatusPill>
      </div>
      {isMember ? (
        <CoverageGauge
          unit={unit}
          capLabel={
            unit.cap.type === "limited"
              ? t("cap", { amount: formatMoney(unit.cap.amount, { locale: formatLocale, isCompact: true }) })
              : undefined
          }
        />
      ) : null}
      <dl className="flex flex-col gap-1 text-sm">
        {rows.map(({ key, label, value }) => (
          <div key={key} className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-semibold">{amount(value)}</dd>
          </div>
        ))}
        {isMember ? (
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">
              <GlossaryTerm termKey="coverageCap" />
            </dt>
            <dd className="tabular-nums">
              {unit.cap.type === "limited" ? money(unit.cap.amount) : t("noCap")}
            </dd>
          </div>
        ) : null}
      </dl>
      {unit.uncoveredByReason.length === 0 ? null : (
        <ul className="flex flex-col gap-1 rounded-md bg-uncovered-soft px-3 py-2 text-sm text-uncovered-foreground">
          {unit.uncoveredByReason.map(({ reason, amount: value }) => (
            <li key={reason} className="flex items-baseline justify-between gap-4">
              <span>{t(`reasons.${reason}`)}</span>
              {amount(value)}
            </li>
          ))}
        </ul>
      )}
      {children}
      <DebtNettingWarning unit={unit} />
      {unit.isComplete ? null : <p className="text-meta text-muted-foreground">{t("incomplete")}</p>}
      {unit.isNettingOrderAssumed ? (
        <p className="text-meta text-muted-foreground">{t("nettingAssumed")}</p>
      ) : null}
      {unit.positions.length < 2 ? null : (
        <details>
          <summary className="cursor-pointer text-sm font-medium text-brand-foreground">
            {t("products")}
          </summary>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {unit.positions.map((position) => (
              <li key={position.positionId} className="flex items-baseline justify-between gap-4">
                <span className="text-muted-foreground">{getProductName(position.positionId)}</span>
                <PrivateValue
                  value={t("coveredOf", {
                    covered: money(position.covered),
                    total: money(position.total),
                  })}
                  className="text-right tabular-nums"
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
