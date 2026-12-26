// SPDX-License-Identifier: AGPL-3.0-only
import { isZeroMoney, type IsoDate, type Money } from "@tego/core";
import { getLocale, getTranslations } from "next-intl/server";

import { formatDecimal } from "../../../i18n/format-decimal";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { type PositionWithBalance } from "../../balances/balance-repository";
import { PrivateValue } from "../../privacy/private-value";
import { getClaimBalance, listPaymentProducts } from "../claim-payment-service";
import { type StoppedPositions } from "../resolution-repository";
import { type SettledClaims, type Settlement } from "../settlement-repository";
import { ClaimPaymentForm } from "./claim-payment-form";
import { ExpectedRecoveryForm } from "./expected-recovery-form";
import { TransferClaimForm } from "./transfer-claim-form";
import { UndoClaimPaymentForm } from "./undo-entry-form";

type SettledClaimsListProps = {
  readonly settlement: Settlement;
  /** The household's open products, to choose where a payment arrived. */
  readonly positions: readonly PositionWithBalance[];
  readonly stopped: StoppedPositions;
  readonly today: IsoDate;
  readonly acquirers: readonly { readonly id: string; readonly name: string }[];
  /** Who took over the deposits, if the failure says so. */
  readonly acquirerId: string | undefined;
};

/** What each person is still owed, what they received, and the forms to record more (ADR-0028 §5). */
export async function SettledClaimsList(props: SettledClaimsListProps) {
  const { settlement, positions, stopped, today, acquirers, acquirerId } = props;
  const locale = await getLocale();
  const t = await getTranslations("settlement");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const { settlementId, resolutionDate } = settlement;

  return settlement.shares.map((share: SettledClaims) => {
    const { householdMemberId, ownerName, currency, netted, payments } = share;
    const { insuredLeft, claimLeft, received, expected } = getClaimBalance(share);
    const rows: readonly (readonly [Parameters<typeof t>[0], Money])[] = [
      ["summary.insured", insuredLeft],
      ["summary.received", received],
      ["summary.netted", netted],
      ["summary.claim", claimLeft],
      ...(expected === undefined ? [] : ([["summary.expected", expected]] as const)),
    ];
    const isOwed = !isZeroMoney(insuredLeft) || !isZeroMoney(claimLeft);
    const claim = { settlementId, householdMemberId, currency };
    const products = listPaymentProducts(positions, stopped, currency).map(({ positionId, instrument }) => ({
      positionId,
      label: instrument.name,
    }));
    return (
      <section key={`${householdMemberId}/${currency}`} className="flex flex-col gap-3 text-sm">
        <h3 className="text-row-title font-semibold">{t("person", { name: ownerName, currency })}</h3>
        <dl className="flex flex-col gap-1">
          {rows.map(([label, amount]) => (
            <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4">
              <dt className="text-muted-foreground">{t(label)}</dt>
              <dd>
                <PrivateValue
                  value={formatMoney(amount, { locale: formatLocale })}
                  className="font-semibold tabular-nums"
                />
              </dd>
            </div>
          ))}
        </dl>
        {expected === undefined && !isZeroMoney(claimLeft) ? (
          <p className="text-meta text-muted-foreground">{t("estimate.none")}</p>
        ) : null}
        {payments.length === 0 ? null : (
          <ul aria-label={t("payments.title")} className="flex flex-col gap-2">
            {payments.map(({ activityId, kind, date, amount, depositedIn }) => (
              <li
                key={activityId}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-surface px-3 py-2"
              >
                <div className="flex flex-col">
                  <span className="font-semibold">{t(`payments.kinds.${kind}`)}</span>
                  <span className="text-meta text-muted-foreground">
                    {formatIsoDate(date, { locale: formatLocale, dateStyle: "medium" })}
                  </span>
                  {depositedIn === undefined ? null : (
                    <span className="text-meta text-muted-foreground">
                      {t("payments.arrivedIn", { product: depositedIn })}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <PrivateValue
                    value={formatMoney(amount, { locale: formatLocale })}
                    className="font-semibold tabular-nums"
                  />
                  <UndoClaimPaymentForm settlementId={settlementId} activityId={activityId} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {isOwed ? (
          <details>
            <summary className="cursor-pointer font-semibold text-brand-foreground">
              {t("payments.record")}
            </summary>
            <ClaimPaymentForm
              {...claim}
              resolutionDate={resolutionDate}
              today={today}
              canRecover={!isZeroMoney(claimLeft)}
              products={products}
            />
          </details>
        ) : null}
        {isOwed ? (
          <details>
            <summary className="cursor-pointer font-semibold text-brand-foreground">
              {t("transfers.moveClaim")}
            </summary>
            <TransferClaimForm
              {...claim}
              resolutionDate={resolutionDate}
              today={today}
              acquirers={acquirers}
              acquirerId={acquirerId ?? ""}
              closedDeposits={settlement.closed
                .filter(({ hasPage }) => hasPage)
                .map(({ positionId, name }) => ({ positionId, label: name }))}
              products={products}
            />
          </details>
        ) : null}
        {isZeroMoney(claimLeft) ? null : (
          <details>
            <summary className="cursor-pointer font-semibold text-brand-foreground">
              {t("estimate.open")}
            </summary>
            <ExpectedRecoveryForm
              {...claim}
              expected={
                expected === undefined ? "" : formatDecimal(expected.amount, { locale: formatLocale })
              }
            />
          </details>
        )}
      </section>
    );
  });
}
