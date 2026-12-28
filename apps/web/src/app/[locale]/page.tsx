// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateDaysBetween,
  Decimal,
  isInstrumentType,
  parseCurrencyCode,
  parseIsoDate,
  type InstrumentType,
} from "@tego/core";
import { findBusinessDayCalendar } from "@tego/db";
import { getProviderLabel } from "@tego/jurisdictions-loader/catalog";
import { buttonVariants, Card, StatusPill, Tray } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { GlossaryTerm } from "../../components/glossary/glossary-term";
import { AppShell } from "../../components/shell/app-shell";
import { getServerEnv } from "../../env";
import { createAccountRepository } from "../../features/accounts/account-repository";
import { createAlertRepository } from "../../features/alerts/alert-repository";
import { refreshAlerts } from "../../features/alerts/alert-service";
import { SignOutButton } from "../../features/auth/components/sign-out-button";
import { createBalanceRepository } from "../../features/balances/balance-repository";
import { getPositionPrincipal } from "../../features/balances/position-principal";
import { getProductLabel } from "../../features/balances/product-labels";
import { ExampleOffer } from "../../features/example-household/components/example-offer";
import { createCashflowRepository } from "../../features/fixed-income/cashflow-repository";
import { ReturnsSummary } from "../../features/fixed-income/components/returns-summary";
import { createReturnsRepository } from "../../features/fixed-income/returns-repository";
import {
  calculateReturnsByCurrency,
  calculateReturnsInBaseCurrency,
} from "../../features/fixed-income/returns-service";
import { SetRateForm } from "../../features/fx/components/set-rate-form";
import { createFxRateRepository } from "../../features/fx/fx-rate-repository";
import { createHouseholdRepository } from "../../features/households/household-repository";
import { findHouseholdToName, getCurrentHousehold } from "../../features/households/household-service";
import { getHouseholdCoverage } from "../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../features/insurance-coverage/create-coverage-dependencies";
import { getNetWorth } from "../../features/net-worth/net-worth-service";
import { createPhysicalAssetRepository } from "../../features/physical-assets/physical-asset-repository";
import { PrivateValue } from "../../features/privacy/private-value";
import { listStoppedDeposits } from "../../features/resolutions/claim-payment-service";
import { FrozenMoneyNotice } from "../../features/resolutions/components/frozen-money-notice";
import { SettledMoneyNotice } from "../../features/resolutions/components/settled-money-notice";
import {
  createResolutionRepository,
  isPaymentPaused,
} from "../../features/resolutions/resolution-repository";
import { createSettlementRepository } from "../../features/resolutions/settlement-repository";
import { listSettlementSummaries } from "../../features/resolutions/settlement-service";
import { formatDecimal } from "../../i18n/format-decimal";
import { formatIsoDate } from "../../i18n/format-iso-date";
import { formatMoney } from "../../i18n/format-money";
import { Link, redirect } from "../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../i18n/routing";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { toMessageKey } from "../../server/domain-error-mapping";
import { getRequestTenantContext } from "../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** A rate older than this many days is flagged so the user updates it. */
const STALE_RATE_DAYS = 7;

export default async function HomePage() {
  const locale = await getLocale();
  const t = await getTranslations();
  const context = await getRequestTenantContext();

  if (!context.ok) {
    if (context.error.code === "unauthenticated") {
      redirect({ href: "/sign-in", locale });
    }
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <Card className="flex items-center justify-between gap-4">
          <p role="alert">{t(toMessageKey(context.error.code))}</p>
          <SignOutButton side="top" />
        </Card>
      </main>
    );
  }

  const db = getDatabase();
  const env = getServerEnv();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const today = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);

  const households = createHouseholdRepository(db);
  const household = await getCurrentHousehold(context.value, households);
  // Every screen already names it for people with more than one.
  const isNamedAbove = (await findHouseholdToName(context.value, households)) !== undefined;
  const accounts = await createAccountRepository(db).listAccounts(context.value.tenantId);
  const allAssets = await createPhysicalAssetRepository(db).listAssets(context.value.tenantId);
  const assets = allAssets.filter(({ soldOn }) => soldOn === null);
  const soldAssets = allAssets.filter(({ soldOn }) => soldOn !== null);
  const balances = createBalanceRepository(db);
  const positions = await balances.listPositionsWithLatestBalance(context.value.tenantId);
  const coverage = await getHouseholdCoverage(context.value, createCoverageDependencies(db, today));
  const netWorth =
    baseCurrency.ok && coverage.ok
      ? await getNetWorth(context.value, coverage.value, {
          baseCurrency: baseCurrency.value,
          fxRates: createFxRateRepository(db),
        })
      : undefined;
  const alerts = createAlertRepository(db);
  if (baseCurrency.ok) {
    await refreshAlerts(context.value, {
      ...createCoverageDependencies(db, today),
      alerts,
      baseCurrency: baseCurrency.value,
    });
  }
  const alertCounts = await alerts.countOpenAlerts(context.value.tenantId);
  const resolutions = createResolutionRepository(db);
  const stopped = await resolutions.listStoppedPositions(context.value.tenantId, today);
  const settlements = await listSettlementSummaries(context.value, {
    settlements: createSettlementRepository(db),
    resolutions,
    asOf: today,
  });
  const overdueCount = (
    await createCashflowRepository(db).listOverdueCashflows(context.value.tenantId)
  ).filter((payment) => !isPaymentPaused(stopped, payment)).length;
  const returnsInput = { tenantId: context.value.tenantId, asOf: today };
  const returnsDependencies = {
    returns: createReturnsRepository(db),
    loadCalendar: (reference: Parameters<typeof findBusinessDayCalendar>[1]) =>
      findBusinessDayCalendar(db, reference),
    frozen: await listStoppedDeposits(context.value, {
      settlements: createSettlementRepository(db),
      resolutions,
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

  const missingCurrencies =
    netWorth !== undefined && !netWorth.ok && netWorth.error.code === "missing_fx_rate"
      ? [...new Set(positions.map(({ instrument }) => instrument.currency))].filter(
          (currency) => currency !== env.DEFAULT_BASE_CURRENCY,
        )
      : [];

  return (
    <AppShell>
      <header className="flex flex-col gap-3">
        {household.ok && !isNamedAbove ? (
          <StatusPill tone="neutral" className="self-start">
            {t("home.household", { name: household.value.name })}
          </StatusPill>
        ) : null}
        <h1 className="font-serif text-page-title font-bold">{t("home.title")}</h1>
        <p className="text-lead text-muted-foreground">
          {t("home.greeting", { name: context.value.userName })}
        </p>
      </header>

      <section className="mt-10 flex flex-col gap-2">
        <p className="text-overline font-medium tracking-[0.06em] text-subtle-foreground uppercase">
          <GlossaryTerm termKey="netWorth" />
        </p>
        {netWorth?.ok === true ? (
          <>
            <PrivateValue
              value={formatMoney(netWorth.value.total, { locale: formatLocale })}
              className="text-balance tabular-nums"
            />
            {netWorth.value.byCurrency.length > 1 ? (
              <ul className="flex flex-wrap gap-x-4 text-meta text-muted-foreground">
                {netWorth.value.byCurrency.map((amount) => (
                  <li key={amount.currency}>
                    <PrivateValue
                      value={formatMoney(amount, { locale: formatLocale })}
                      className="tabular-nums"
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            {netWorth.value.rates.map((rate) => {
              const rateDate = parseIsoDate(rate.rateDate);
              const isStale = rateDate.ok && calculateDaysBetween(rateDate.value, today) > STALE_RATE_DAYS;
              return (
                <div key={rate.id} className="flex flex-col gap-2">
                  <p className="text-meta text-muted-foreground">
                    <GlossaryTerm termKey="exchangeRate" />{" "}
                    {t("netWorth.rateLine", {
                      base: rate.base,
                      rate: formatDecimal(new Decimal(rate.rate), { locale: formatLocale }),
                      quote: rate.quote,
                      origin: rate.origin,
                      source: getProviderLabel({ providerId: rate.source, language: locale }) ?? rate.source,
                      date: rateDate.ok
                        ? formatIsoDate(rateDate.value, { locale: formatLocale, dateStyle: "medium" })
                        : rate.rateDate,
                    })}
                  </p>
                  {isStale ? (
                    <Card className="flex flex-col gap-3 bg-uncovered-soft shadow-none">
                      <p className="text-uncovered-foreground">{t("netWorth.staleRate")}</p>
                      <SetRateForm
                        currency={rate.base}
                        baseCurrency={env.DEFAULT_BASE_CURRENCY}
                        today={today}
                      />
                    </Card>
                  ) : null}
                </div>
              );
            })}
          </>
        ) : null}
        {positions.length === 0 ? null : (
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {[
              { href: "/net-worth", label: t("netWorth.history.view") },
              { href: "/breakdown", label: t("breakdown.view") },
              { href: "/income", label: t("income.view") },
              { href: "/performance", label: t("performance.view") },
              { href: "/projection", label: t("projection.view") },
              { href: "/retirement", label: t("retirement.view") },
              { href: "/goals", label: t("goals.view") },
            ].map(({ href, label }) => (
              <li key={href}>
                <Link href={href} className="text-brand-foreground underline-offset-4 hover:underline">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {netWorth?.ok === true ? <FrozenMoneyNotice frozen={netWorth.value.frozen} /> : null}
        <SettledMoneyNotice settlements={settlements} />
        {alertCounts.open > 0 ? (
          <Card className="mt-2 flex flex-wrap items-center justify-between gap-3 bg-uncovered-soft shadow-none">
            <p className="text-uncovered-foreground">
              {alertCounts.unread > 0
                ? t("alerts.unreadNotice", { count: alertCounts.unread })
                : t("alerts.openNotice", { count: alertCounts.open })}
            </p>
            <Link href="/alerts" className={buttonVariants({ variant: "outline", size: "small" })}>
              {t("alerts.view")}
            </Link>
          </Card>
        ) : null}
        {overdueCount > 0 ? (
          <Card className="mt-2 flex flex-wrap items-center justify-between gap-3 bg-uncovered-soft shadow-none">
            <p className="text-uncovered-foreground">{t("deposits.lateNotice", { count: overdueCount })}</p>
          </Card>
        ) : null}
        {missingCurrencies.length > 0 ? (
          <Card className="mt-2 flex flex-col gap-3 bg-uncovered-soft shadow-none">
            <p className="text-uncovered-foreground">
              {t("netWorth.missingRate", { currencies: missingCurrencies.join(", ") })}
            </p>
            {missingCurrencies.map((currency) => (
              <SetRateForm
                key={currency}
                currency={currency}
                baseCurrency={env.DEFAULT_BASE_CURRENCY}
                today={today}
              />
            ))}
          </Card>
        ) : null}
      </section>

      {returns.length === 0 ? null : (
        <section className="mt-10 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("deposits.returns")}</h2>
          <ReturnsSummary returns={returns} converted={converted} formatLocale={formatLocale} showCurrency />
          <p className="text-meta text-muted-foreground">{t("deposits.returnsNote")}</p>
        </section>
      )}

      <section className="mt-10 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-serif text-insight font-medium">{t("accounts.title")}</h2>
          <Link href="/accounts/new" className={buttonVariants({ size: "small" })}>
            {t("accounts.add")}
          </Link>
        </div>
        <Tray className="flex flex-col gap-2">
          {accounts.length === 0 ? (
            <>
              <Card className="bg-brand-soft shadow-none">
                <p>{t("accounts.empty")}</p>
              </Card>
              <Card>
                <ExampleOffer context={context.value} />
              </Card>
            </>
          ) : (
            accounts.map((account) => {
              const accountPositions = positions.filter((position) => position.accountId === account.id);
              return (
                <Link key={account.id} href={`/accounts/${account.id}`} className="block rounded-lg">
                  <Card className="flex flex-col gap-3 transition-colors duration-200 hover:bg-accent">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-row-title font-semibold">{account.name}</span>
                      <span className="text-meta text-muted-foreground">
                        {account.institution?.name ?? t("accounts.noInstitution")}
                      </span>
                    </div>
                    {accountPositions.length === 0 ? (
                      <span className="text-meta text-muted-foreground">
                        {t("accounts.productCount", { count: 0 })}
                      </span>
                    ) : (
                      <ul className="flex flex-col gap-1">
                        {accountPositions.map((position) => {
                          const principal = getPositionPrincipal(position);
                          return (
                            <li
                              key={position.positionId}
                              className="flex items-baseline justify-between gap-4 text-sm"
                            >
                              <span className="text-muted-foreground">
                                {position.instrument.instrumentType === "claim"
                                  ? position.instrument.name
                                  : getProductLabel({
                                      ...position.instrument,
                                      language: locale,
                                      translateType,
                                    })}
                              </span>
                              {principal === undefined ? null : (
                                <PrivateValue
                                  value={formatMoney(principal, { locale: formatLocale })}
                                  className="font-semibold tabular-nums"
                                />
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Card>
                </Link>
              );
            })
          )}
        </Tray>
      </section>

      <section className="mt-10 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-serif text-insight font-medium">{t("assets.title")}</h2>
          <Link href="/assets/new" className={buttonVariants({ variant: "outline", size: "small" })}>
            {t("assets.add")}
          </Link>
        </div>
        {assets.length === 0 ? (
          <p className="text-muted-foreground">{t("assets.empty")}</p>
        ) : (
          <Tray className="flex flex-col gap-2">
            {assets.map((asset) => {
              const position = positions.find(({ positionId }) => positionId === asset.positionId);
              const value = position === undefined ? undefined : getPositionPrincipal(position);
              return (
                <Link key={asset.assetId} href={`/assets/${asset.assetId}`} className="block rounded-lg">
                  <Card className="flex items-baseline justify-between gap-4 transition-colors duration-200 hover:bg-accent">
                    <span className="flex flex-col">
                      <span className="text-row-title font-semibold">{asset.name}</span>
                      <span className="text-meta text-muted-foreground">
                        {isInstrumentType(asset.instrumentType) ? translateType(asset.instrumentType) : null}
                      </span>
                    </span>
                    {value === undefined ? null : (
                      <PrivateValue
                        value={formatMoney(value, { locale: formatLocale })}
                        className="font-semibold tabular-nums"
                      />
                    )}
                  </Card>
                </Link>
              );
            })}
          </Tray>
        )}
        {soldAssets.length === 0 ? null : (
          <details>
            <summary className="cursor-pointer text-sm font-medium">{t("assets.soldTitle")}</summary>
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {soldAssets.map(({ assetId, name }) => (
                <li key={assetId}>
                  <Link
                    href={`/assets/${assetId}`}
                    className="text-brand-foreground underline-offset-4 hover:underline"
                  >
                    {name}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </AppShell>
  );
}
