// SPDX-License-Identifier: AGPL-3.0-only
import {
  parseCurrencyCode,
  sumMoney,
  type CashflowStatus,
  type InstrumentType,
  type IsoDate,
} from "@tego/core";
import { findBusinessDayCalendar, parseFixedRateTerms, type CalendarReference } from "@tego/db";
import { Card, StatusPill, Tray, type StatusPillProps } from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { DeleteForm } from "../../../../components/forms/delete-form";
import { RenameForm } from "../../../../components/forms/rename-form";
import { GlossaryTerm } from "../../../../components/glossary/glossary-term";
import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { getProductLabel } from "../../../../features/balances/product-labels";
import { calculateDepositValue } from "../../../../features/fixed-income/calculate-deposit-value";
import { createCashflowRepository } from "../../../../features/fixed-income/cashflow-repository";
import { CorrectTermsForm } from "../../../../features/fixed-income/components/correct-terms-form";
import { PaymentReceiptControls } from "../../../../features/fixed-income/components/payment-receipt-controls";
import { RenewDepositForm } from "../../../../features/fixed-income/components/renew-deposit-form";
import { ReturnsSummary } from "../../../../features/fixed-income/components/returns-summary";
import { createDepositRepository } from "../../../../features/fixed-income/deposit-repository";
import { createReturnsRepository } from "../../../../features/fixed-income/returns-repository";
import {
  calculateDepositValues,
  calculateReturnsByCurrency,
  calculateReturnsInBaseCurrency,
} from "../../../../features/fixed-income/returns-service";
import { undoRenewalAction } from "../../../../features/fixed-income/rollover-actions";
import { createRolloverRepository } from "../../../../features/fixed-income/rollover-repository";
import { calculateDefaultRenewalPrincipal } from "../../../../features/fixed-income/rollover-service";
import { toFormTerms } from "../../../../features/fixed-income/to-form-terms";
import { createFxRateRepository } from "../../../../features/fx/fx-rate-repository";
import { PrivateValue } from "../../../../features/privacy/private-value";
import { deleteProductAction, renameProductAction } from "../../../../features/products/actions";
import { listStoppedDeposits } from "../../../../features/resolutions/claim-payment-service";
import {
  createResolutionRepository,
  isPaymentPaused,
} from "../../../../features/resolutions/resolution-repository";
import { createSettlementRepository } from "../../../../features/resolutions/settlement-repository";
import { createTransferRepository } from "../../../../features/resolutions/transfer-repository";
import { formatDecimal } from "../../../../i18n/format-decimal";
import { formatIsoDate } from "../../../../i18n/format-iso-date";
import { formatMoney } from "../../../../i18n/format-money";
import { formatPercent } from "../../../../i18n/format-percent";
import { Link, redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type PositionPageProps = { readonly params: Promise<{ positionId: string }> };

/** Status pill tone per reconciliation status; the label carries the meaning, color only reinforces it. */
const TONE_BY_STATUS: Record<CashflowStatus, NonNullable<StatusPillProps["tone"]>> = {
  expected: "neutral",
  paid: "gain",
  partial: "uncovered",
  late: "uncovered",
  missed: "loss",
  cancelled: "neutral",
};

/** A deposit valued from its terms: its value today, next payment, payment calendar and conditions. */
export default async function PositionPage({ params }: PositionPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { positionId } = await params;
  const db = getDatabase();
  const deposit = await createDepositRepository(db).findDeposit(context.value.tenantId, positionId);
  const currency = deposit === undefined ? undefined : parseCurrencyCode(deposit.instrument.currency);
  if (deposit === undefined || currency?.ok !== true) notFound();
  const transferRepository = createTransferRepository(db);
  const movedTo = await transferRepository.findTransferredTo(context.value.tenantId, positionId);
  if (movedTo !== undefined) redirect({ href: `/positions/${movedTo}`, locale });
  const origin = (await transferRepository.listTransfers(context.value.tenantId)).find(
    (transfer) => transfer.positionId === positionId,
  );
  const parsed = parseFixedRateTerms(deposit.instrument.terms, currency.value);
  if (!parsed.ok) notFound();
  const { terms } = parsed.value;

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const money = (value: Parameters<typeof formatMoney>[0]) => formatMoney(value, { locale: formatLocale });
  const date = (value: Parameters<typeof formatIsoDate>[0]) =>
    formatIsoDate(value, { locale: formatLocale, dateStyle: "medium" });
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);

  const loadCalendar = (reference: CalendarReference) => findBusinessDayCalendar(db, reference);
  const returnsRepository = createReturnsRepository(db);
  const stopped = await createResolutionRepository(db).listStoppedPositions(context.value.tenantId, today);
  const resolution = stopped.get(positionId);
  const isPaused = (payment: { readonly dueDate: IsoDate; readonly status: CashflowStatus }) =>
    payment.status !== "paid" && isPaymentPaused(stopped, { positionId, dueDate: payment.dueDate });
  const value =
    (
      await calculateDepositValues(context.value.tenantId, {
        returns: returnsRepository,
        loadCalendar,
        frozen: stopped,
        asOf: today,
        ...(resolution?.isSettled === true ? { positionId } : {}),
      })
    ).get(positionId) ??
    // A deposit already renewed is closed; only its terms still say something.
    (await calculateDepositValue({
      terms: deposit.instrument.terms,
      currency: currency.value,
      asOf: today,
      loadCalendar,
    }));
  const payments = (
    await createCashflowRepository(db).listExpectedCashflows(context.value.tenantId, positionId)
  ).filter(({ status }) => status !== "cancelled");
  const totalInterest = sumMoney(
    payments.filter(({ kind }) => kind === "coupon").map(({ amount }) => amount),
    currency.value,
  );
  const rollovers = createRolloverRepository(db);
  const renewal = await rollovers.findRenewal(context.value.tenantId, positionId);
  const previous = await rollovers.listChain(context.value.tenantId, positionId);
  const baseCurrency = parseCurrencyCode(getServerEnv().DEFAULT_BASE_CURRENCY);
  const returnsInput = {
    tenantId: context.value.tenantId,
    asOf: today,
    positionIds: [positionId, ...previous.map(({ positionId: id }) => id)],
  };
  const returnsDependencies = {
    returns: returnsRepository,
    loadCalendar,
    frozen: await listStoppedDeposits(context.value, {
      settlements: createSettlementRepository(db),
      resolutions: createResolutionRepository(db),
      asOf: today,
    }),
  };
  const returns = await calculateReturnsByCurrency(returnsInput, returnsDependencies);
  const converted = baseCurrency.ok
    ? await calculateReturnsInBaseCurrency(returnsInput, {
        ...returnsDependencies,
        fxRates: createFxRateRepository(db),
        baseCurrency: baseCurrency.value,
      })
    : undefined;
  const finalCoupon = payments.find(
    ({ kind, unadjustedDate }) => kind === "coupon" && unadjustedDate === terms.maturityDate,
  );
  const maturityPayment = payments.find(({ kind }) => kind === "principal");
  const canRenew = renewal === undefined && resolution === undefined && today >= terms.maturityDate;
  const next = payments.find(
    (payment) => (payment.status === "expected" || payment.status === "late") && !isPaused(payment),
  );

  return (
    <AppShell>
      <Link
        href={`/accounts/${deposit.accountId}`}
        className="text-sm text-brand-foreground underline-offset-4 hover:underline"
      >
        {t("deposits.back", { account: deposit.accountName })}
      </Link>

      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{deposit.instrument.name}</h1>
        <p className="text-lead text-muted-foreground">
          {getProductLabel({ ...deposit.instrument, language: locale, translateType })}
          {deposit.institutionName === null ? null : ` · ${deposit.institutionName}`}
        </p>
        {deposit.issuerName === null ? null : (
          <p className="text-muted-foreground">
            {t("products.issuedBy", { institution: deposit.issuerName })}
          </p>
        )}
      </header>

      {origin === undefined ? null : (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-3 bg-surface shadow-none">
          <p>
            {t("settlement.transfers.cameFrom", {
              institution: origin.source.name,
              date: date(origin.transferredOn),
            })}
          </p>
          <Link
            href={`/coverage/institutions/${origin.source.institutionId}`}
            className="font-semibold underline-offset-4 hover:underline"
          >
            {t("settlement.open")}
          </Link>
        </Card>
      )}
      {resolution === undefined ? null : (
        <Card className="mt-6 bg-uncovered-soft text-uncovered-foreground shadow-none">
          <p>
            {t(resolution.isSettled ? "settlement.depositSettled" : "resolutions.depositFrozen", {
              date: date(resolution.resolutionDate),
            })}
          </p>
        </Card>
      )}
      {renewal === undefined ? null : (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-3 bg-brand-soft shadow-none">
          <p>{t("deposits.renewedOn", { date: date(renewal.openedOn) })}</p>
          <Link
            href={`/positions/${renewal.positionId}`}
            className="font-semibold underline-offset-4 hover:underline"
          >
            {t("deposits.viewRenewal")}
          </Link>
        </Card>
      )}
      {previous[0] === undefined ? null : (
        <Card className="mt-6 flex flex-wrap items-center justify-between gap-3 bg-surface shadow-none">
          <p>{t("deposits.renewalOf", { name: previous[0].name })}</p>
          <Link
            href={`/positions/${previous[0].positionId}`}
            className="font-semibold underline-offset-4 hover:underline"
          >
            {t("deposits.viewPrevious")}
          </Link>
        </Card>
      )}

      {canRenew ? (
        <section className="mt-8">
          <RenewDepositForm
            positionId={positionId}
            couponFrequency={terms.couponFrequency}
            principalWithInterest={formatDecimal(
              calculateDefaultRenewalPrincipal({
                principal: terms.principal,
                finalInterest: finalCoupon?.amount,
                reinvestInterest: true,
              }).amount,
              { locale: formatLocale },
            )}
            principalOnly={formatDecimal(terms.principal.amount, { locale: formatLocale })}
            startDate={maturityPayment?.dueDate ?? terms.maturityDate}
          />
        </section>
      ) : null}

      <section className="mt-10 flex flex-col gap-2">
        <p className="text-overline font-medium tracking-[0.06em] text-subtle-foreground uppercase">
          {t("deposits.principal")}
        </p>
        <PrivateValue value={money(terms.principal)} className="text-balance tabular-nums" />
        <p className="text-meta text-muted-foreground">
          {t("deposits.rateLine", {
            rate: formatPercent(terms.rate, { locale: formatLocale, maximumFractionDigits: 4 }),
            date: date(terms.maturityDate),
          })}
        </p>
      </section>

      <section className="mt-8 grid gap-4 sm:grid-cols-2">
        <Card className="flex flex-col gap-1">
          <span className="text-meta text-muted-foreground">
            <GlossaryTerm termKey="accruedInterest" />{" "}
            {t("deposits.accruedToday", { date: date(resolution?.resolutionDate ?? today) })}
          </span>
          {value === undefined ? null : (
            <PrivateValue
              value={money(value.accruedInterest)}
              className="text-row-title font-semibold tabular-nums"
            />
          )}
        </Card>
        <Card className="flex flex-col gap-1">
          <span className="text-meta text-muted-foreground">{t("deposits.nextPayment")}</span>
          {next === undefined ? (
            <span className="text-row-title">{t("deposits.noNextPayment")}</span>
          ) : (
            <span className="text-row-title font-semibold tabular-nums">
              {t.rich("deposits.nextPaymentValue", {
                amount: () => <PrivateValue value={money(next.amount)} className="tabular-nums" />,
                date: date(next.dueDate),
              })}
            </span>
          )}
        </Card>
      </section>

      <p className="mt-8 font-serif text-insight">
        {t.rich("deposits.totalInterest", {
          amount: () => <PrivateValue value={money(totalInterest)} className="text-gain-foreground" />,
        })}
      </p>

      {returns.length === 0 ? null : (
        <section className="mt-8 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("deposits.returns")}</h2>
          <ReturnsSummary
            returns={returns}
            converted={converted}
            formatLocale={formatLocale}
            showCurrency={false}
          />
          {previous.length === 0 ? null : (
            <p className="text-meta text-muted-foreground">{t("deposits.returnsChainNote")}</p>
          )}
        </section>
      )}

      <section className="mt-8 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("deposits.payments")}</h2>
        <Tray className="flex flex-col gap-2">
          {payments.map((payment) => (
            <Card key={payment.id} className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-row-title font-semibold">{date(payment.dueDate)}</span>
                <span className="text-meta text-muted-foreground">
                  {payment.kind === "coupon" ? (
                    <GlossaryTerm termKey="coupon" />
                  ) : (
                    t("deposits.kinds.principal")
                  )}
                </span>
                {payment.unadjustedDate === payment.dueDate ? null : (
                  <span className="text-meta text-subtle-foreground">
                    {t("deposits.movedFrom", { date: date(payment.unadjustedDate) })}
                  </span>
                )}
              </div>
              <div className="flex flex-col items-end gap-1">
                <PrivateValue
                  value={money(payment.amount)}
                  className="text-row-title font-semibold tabular-nums"
                />
                {isPaused(payment) ? (
                  <StatusPill tone="neutral">{t("resolutions.paused")}</StatusPill>
                ) : (
                  <StatusPill tone={TONE_BY_STATUS[payment.status]}>
                    {t(`deposits.statuses.${payment.status}`)}
                  </StatusPill>
                )}
              </div>
              {resolution?.isSettled === true ? null : (
                <PaymentReceiptControls
                  cashflowId={payment.id}
                  hasReceipt={payment.status === "paid" || payment.status === "partial"}
                  canRecord={payment.status !== "paid"}
                  defaultAmount={formatDecimal(payment.amount.amount, { locale: formatLocale })}
                  defaultDate={payment.dueDate <= today ? payment.dueDate : today}
                  today={today}
                />
              )}
            </Card>
          ))}
        </Tray>
      </section>

      <section className="mt-8 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("deposits.terms")}</h2>
        <Card>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <div className="flex flex-col gap-0.5">
              <dt className="text-meta text-muted-foreground">{t("deposits.couponFrequency")}</dt>
              <dd>{t(`deposits.frequencies.${terms.couponFrequency}`)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-meta text-muted-foreground">
                <GlossaryTerm termKey="dayCount" />
              </dt>
              <dd>{t(`deposits.dayCounts.${terms.dayCount}`)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-meta text-muted-foreground">{t("deposits.businessDayConventionLabel")}</dt>
              <dd>{t(`deposits.businessDayConventions.${terms.businessDayConvention}`)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-meta text-muted-foreground">
                <GlossaryTerm termKey="compounding" />
              </dt>
              <dd>{t(`deposits.compoundingMethods.${terms.compounding}`)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-meta text-muted-foreground">
                <GlossaryTerm termKey="earlyRedemption" />
              </dt>
              <dd>{t(`deposits.earlyRedemptionRules.${terms.earlyRedemption.type}`)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-meta text-muted-foreground">{t("deposits.startDate")}</dt>
              <dd>{date(terms.startDate)}</dd>
            </div>
          </dl>
        </Card>
      </section>

      <details className="mt-8">
        <summary className="cursor-pointer text-sm font-medium">{t("products.changes")}</summary>
        <Card className="mt-4 flex flex-col gap-8">
          <RenameForm id={positionId} name={deposit.instrument.name} action={renameProductAction} />
          <section className="flex flex-col gap-3">
            <h2 className="font-serif text-insight font-medium">{t("products.correct")}</h2>
            <CorrectTermsForm
              positionId={positionId}
              terms={toFormTerms(terms, formatLocale)}
              initial={{
                principal: formatDecimal(terms.principal.amount, { locale: formatLocale }),
                annualRatePercent: formatDecimal(terms.rate.times(100), { locale: formatLocale }),
                startDate: terms.startDate,
                maturityDate: terms.maturityDate,
              }}
              isRenewal={previous.length > 0}
            />
          </section>
          {previous.length === 0 ? null : (
            <DeleteForm
              id={positionId}
              title={t("deposits.undoRenewal")}
              hint={t("deposits.undoRenewalHint")}
              confirm={t("deposits.confirmUndoRenewal")}
              action={undoRenewalAction}
            />
          )}
          <DeleteForm
            id={positionId}
            title={t("products.delete")}
            hint={t("products.deleteHint")}
            confirm={t("products.confirmDelete")}
            action={deleteProductAction}
          />
        </Card>
      </details>
    </AppShell>
  );
}
