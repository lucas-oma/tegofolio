// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateDaysBetween,
  createRate,
  parseCurrencyCode,
  type DatedPrice,
  type InstrumentType,
  type IsoDate,
  type Money,
} from "@tego/core";
import { Card, StatusPill, Tray } from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { type ReactNode } from "react";
import { z } from "zod";

import { DeleteForm } from "../../../../components/forms/delete-form";
import { RenameForm } from "../../../../components/forms/rename-form";
import { GlossaryTerm } from "../../../../components/glossary/glossary-term";
import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { createAccountRepository } from "../../../../features/accounts/account-repository";
import { createBalanceRepository } from "../../../../features/balances/balance-repository";
import { getProductLabel } from "../../../../features/balances/product-labels";
import { createFxRateRepository } from "../../../../features/fx/fx-rate-repository";
import { GuideLink } from "../../../../features/guide/components/guide-link";
import { PriceSourcePanel } from "../../../../features/investments/components/price-source-panel";
import { RecordEntryForm } from "../../../../features/investments/components/record-entry-form";
import { SetPriceForm } from "../../../../features/investments/components/set-price-form";
import { SetUnitsForm } from "../../../../features/investments/components/set-units-form";
import { UndoEntryForm } from "../../../../features/investments/components/undo-entry-form";
import { createInvestmentRepository } from "../../../../features/investments/investment-repository";
import {
  calculateInvestmentReturnsInBaseCurrency,
  getInvestment,
} from "../../../../features/investments/investment-service";
import { createMarketDataProvider } from "../../../../features/investments/market-data";
import { type RecordedEntry } from "../../../../features/investments/unit-history";
import { PrivateValue } from "../../../../features/privacy/private-value";
import { deleteProductAction, renameProductAction } from "../../../../features/products/actions";
import { CountryForm } from "../../../../features/products/components/country-form";
import { listCountryOptions } from "../../../../features/products/country-options";
import { listPaymentProducts } from "../../../../features/resolutions/claim-payment-service";
import { createResolutionRepository } from "../../../../features/resolutions/resolution-repository";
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

/** After this many days a price is marked as old. */
const OLD_PRICE_DAYS = 30;
/** The latest prices listed. */
const LISTED_PRICES = 100;

type InvestmentPageProps = { readonly params: Promise<{ positionId: string }> };

function Figure({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-1">
      <span className="text-meta text-muted-foreground">{label}</span>
      {children}
    </Card>
  );
}

/** A share, fund or coin: what it's worth, what it earned, and everything recorded on it. */
export default async function InvestmentPage({ params }: InvestmentPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { positionId } = await params;
  if (!z.uuid().safeParse(positionId).success) notFound();
  const db = getDatabase();
  const { tenantId } = context.value;
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const found = await getInvestment(context.value, positionId, {
    investments: createInvestmentRepository(db),
    asOf: today,
  });
  if (!found.ok) notFound();
  const investment = found.value;
  const { returns, latestPrice, possibleSplit, history, moneyProducts } = investment;
  const hasAutomaticPrices = createMarketDataProvider(getServerEnv()) !== undefined;
  const followedSymbol = investment.priceSource === null ? undefined : (investment.symbol ?? undefined);
  const { holding } = returns;
  const baseCurrency = parseCurrencyCode(getServerEnv().DEFAULT_BASE_CURRENCY);
  const converted = baseCurrency.ok
    ? await calculateInvestmentReturnsInBaseCurrency(context.value, investment, {
        fxRates: createFxRateRepository(db),
        baseCurrency: baseCurrency.value,
        asOf: today,
      })
    : undefined;
  const since = history.opening?.date;
  const accountNames = new Map(
    (await createAccountRepository(db).listAccounts(tenantId)).map(({ id, name }) => [id, name]),
  );
  const products = listPaymentProducts(
    await createBalanceRepository(db).listPositionsWithLatestBalance(tenantId),
    await createResolutionRepository(db).listStoppedPositions(tenantId, today),
    history.currency,
  ).map((product) => ({
    positionId: product.positionId,
    label: [product.instrument.name, accountNames.get(product.accountId)].filter(Boolean).join(" · "),
  }));

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);
  const money = (value: Money, isSigned = false) => formatMoney(value, { locale: formatLocale, isSigned });
  const units = (value: Parameters<typeof formatDecimal>[0]) =>
    formatDecimal(value, { locale: formatLocale, maximumFractionDigits: 10 });
  // A unit's price can have more decimals than its currency.
  const unitPrice = (price: Money) => `${price.currency} ${units(price.amount)}`;
  const date = (value: IsoDate) => formatIsoDate(value, { locale: formatLocale, dateStyle: "medium" });
  const isOld = (price: DatedPrice) => calculateDaysBetween(price.date, today) > OLD_PRICE_DAYS;
  const describe = (entry: RecordedEntry): string => {
    switch (entry.type) {
      case "buy":
      case "sell":
        return t(`investments.entries.${entry.type}`, { quantity: units(entry.quantity) });
      case "split":
        return t("investments.entries.split", { ratio: units(entry.ratio) });
      case "dividend":
      case "fee":
        return t(`investments.entryTypes.${entry.type}`);
    }
  };
  const gain = (value: Money | undefined, unknown: string) =>
    value === undefined ? (
      <span className="text-muted-foreground">{unknown}</span>
    ) : (
      <PrivateValue
        value={money(value, true)}
        className={`text-row-title font-semibold tabular-nums ${value.amount.isZero() ? "" : value.amount.isNegative() ? "text-loss-foreground" : "text-gain-foreground"}`}
      />
    );
  const missing = t(holding.cost === undefined ? "investments.missingCost" : "investments.missingPrice");

  return (
    <AppShell>
      <Link
        href={`/accounts/${investment.accountId}`}
        className="text-sm text-brand-foreground underline-offset-4 hover:underline"
      >
        {t("deposits.back", { account: investment.accountName })}
      </Link>
      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{investment.name}</h1>
        <p className="text-lead text-muted-foreground">
          {[
            getProductLabel({ ...investment, language: locale, translateType }),
            investment.symbol,
            investment.institutionName,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <GuideLink topic="investments" />
      </header>

      <section className="mt-8 flex flex-col items-start gap-2">
        <p className="text-overline font-medium tracking-[0.06em] text-subtle-foreground uppercase">
          {t("investments.value")}
        </p>
        {returns.value === undefined ? (
          <p className="text-lead text-muted-foreground">{t("investments.noPrice")}</p>
        ) : (
          <PrivateValue value={money(returns.value)} className="text-balance tabular-nums" />
        )}
        <p className="text-meta text-muted-foreground">
          <PrivateValue
            value={t("investments.unitsHeld", {
              quantity: units(holding.quantity),
              count: holding.quantity.equals(1) ? 1 : 2,
            })}
            className="tabular-nums"
          />
          {latestPrice === undefined
            ? null
            : ` · ${t("investments.priceOn", { price: unitPrice(latestPrice.price), date: date(latestPrice.date) })}${latestPrice.isManual ? "" : ` (${t("investments.automaticPrice.automatic")})`}`}
        </p>
        {latestPrice === undefined || !isOld(latestPrice) || holding.quantity.isZero() ? null : (
          <StatusPill tone="uncovered">
            {t("investments.oldPrice", { count: calculateDaysBetween(latestPrice.date, today) })}
          </StatusPill>
        )}
      </section>

      <Card className="mt-6">
        <SetPriceForm positionId={positionId} today={today} />
      </Card>

      {possibleSplit === undefined ? null : (
        <Card className="mt-4 flex flex-col gap-1">
          <h2 className="text-row-title font-semibold">{t("investments.automaticPrice.splitTitle")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("investments.automaticPrice.splitBody", {
              date: date(possibleSplit.date),
              before: unitPrice(possibleSplit.before),
              after: unitPrice(possibleSplit.after),
            })}
          </p>
        </Card>
      )}

      {!hasAutomaticPrices && followedSymbol === undefined ? null : (
        <Card className="mt-4 flex flex-col gap-3">
          <h2 className="text-row-title font-semibold">{t("investments.automaticPrice.title")}</h2>
          <PriceSourcePanel
            positionId={positionId}
            currency={history.currency}
            isCoin={investment.instrumentType === "crypto"}
            followedSymbol={followedSymbol}
            isAvailable={hasAutomaticPrices}
          />
        </Card>
      )}

      <section className="mt-8 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("investments.gains")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Figure label={t("investments.totalGain")}>{gain(returns.totalGain, missing)}</Figure>
          <Figure label={<GlossaryTerm termKey="xirr" />}>
            <span className="text-row-title font-semibold tabular-nums">
              {returns.xirr === undefined
                ? t("deposits.notEnoughData")
                : t("investments.yearly", {
                    rate: formatPercent(createRate(returns.xirr), {
                      locale: formatLocale,
                      maximumFractionDigits: 2,
                    }),
                  })}
            </span>
          </Figure>
          <Figure label={<GlossaryTerm termKey="unrealizedGain" />}>
            {gain(returns.unrealizedGain, missing)}
          </Figure>
          <Figure label={<GlossaryTerm termKey="realizedGain" />}>
            {gain(holding.realizedGain, t("investments.missingCost"))}
          </Figure>
          <Figure label={t("investments.income")}>{gain(returns.income, "")}</Figure>
          {converted === undefined ? null : (
            <Figure label={t("investments.totalGainIn", { currency: converted.currency })}>
              {gain(
                converted.returns?.totalGain,
                converted.returns === undefined ? t("deposits.returnsMissingRate") : missing,
              )}
              <span className="text-meta text-muted-foreground">{t("deposits.returnsConvertedNote")}</span>
            </Figure>
          )}
          <Figure label={<GlossaryTerm termKey="averageCost" />}>
            {holding.averageCost === undefined ? (
              <span className="text-muted-foreground">
                {holding.quantity.isZero() ? t("investments.noUnits") : t("investments.missingCost")}
              </span>
            ) : (
              <PrivateValue
                value={
                  // Rounded to cents, a very cheap coin would seem to cost nothing.
                  holding.averageCost.amount.lessThan(1)
                    ? unitPrice(holding.averageCost)
                    : money(holding.averageCost)
                }
                className="text-row-title font-semibold tabular-nums"
              />
            )}
          </Figure>
        </div>
        <p className="text-meta text-muted-foreground">{t("investments.gainsNote")}</p>
      </section>

      <section className="mt-8 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("investments.record")}</h2>
        <Card>
          <RecordEntryForm positionId={positionId} today={today} since={since} moneyProducts={products} />
        </Card>
      </section>

      <section className="mt-8 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("investments.history")}</h2>
        <Tray className="flex flex-col gap-2">
          {history.entries.toReversed().map((entry) => {
            const moneyProduct = moneyProducts.get(entry.activityId);
            return (
              <Card key={entry.activityId} className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <PrivateValue value={describe(entry)} className="text-row-title font-semibold" />
                  <span className="text-meta text-muted-foreground">{date(entry.date)}</span>
                  {moneyProduct === undefined ? null : (
                    <span className="text-meta text-muted-foreground">
                      {t(
                        entry.type === "buy" || entry.type === "fee"
                          ? "investments.moneyCameFrom"
                          : "investments.moneyWentTo",
                        { product: moneyProduct },
                      )}
                    </span>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1">
                  {entry.type === "split" ? null : (
                    <PrivateValue value={money(entry.amount)} className="font-semibold tabular-nums" />
                  )}
                  {(entry.type === "buy" || entry.type === "sell") && entry.fee !== undefined ? (
                    <PrivateValue
                      value={t("investments.withFee", { fee: money(entry.fee) })}
                      className="text-meta text-muted-foreground"
                    />
                  ) : null}
                  <UndoEntryForm
                    positionId={positionId}
                    activityId={entry.activityId}
                    description={`${describe(entry)}, ${date(entry.date)}`}
                  />
                </div>
              </Card>
            );
          })}
          {history.opening === undefined ? null : (
            <Card className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <PrivateValue
                  value={t("investments.entries.start", { quantity: units(history.opening.quantity) })}
                  className="text-row-title font-semibold"
                />
                <span className="text-meta text-muted-foreground">{date(history.opening.date)}</span>
              </div>
              {history.opening.cost === undefined ? null : (
                <PrivateValue value={money(history.opening.cost)} className="font-semibold tabular-nums" />
              )}
            </Card>
          )}
        </Tray>
      </section>

      {history.prices.length < 2 ? null : (
        <details className="mt-8">
          <summary className="cursor-pointer text-sm font-medium">{t("investments.priceHistory")}</summary>
          <Card className="mt-4">
            <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-2 text-sm" tabIndex={0}>
              {history.prices.slice(0, LISTED_PRICES).map((price) => (
                <li key={price.date} className="flex items-baseline justify-between gap-4">
                  <span className="text-muted-foreground">
                    {date(price.date)}
                    {price.isManual ? "" : ` (${t("investments.automaticPrice.automatic")})`}
                  </span>
                  <span className="tabular-nums">{unitPrice(price.price)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </details>
      )}

      <details className="mt-8">
        <summary className="cursor-pointer text-sm font-medium">{t("products.changes")}</summary>
        <Card className="mt-4 flex flex-col gap-6">
          {history.entries.length > 0 ? null : (
            <SetUnitsForm positionId={positionId} today={today} since={since} />
          )}
          <CountryForm
            positionId={positionId}
            countryCode={investment.countryCode}
            countries={listCountryOptions(locale)}
          />
          <RenameForm id={positionId} name={investment.name} action={renameProductAction} />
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
