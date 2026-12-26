// SPDX-License-Identifier: AGPL-3.0-only
import {
  createMoney,
  createRate,
  parseCurrencyCode,
  parseIsoDate,
  type InstrumentType,
  UNIT_INSTRUMENT_TYPES,
} from "@tego/core";
import { findBusinessDayCalendar, loadInsuranceRules, type CalendarReference } from "@tego/db";
import { findPackCatalogEntry, getOwnershipCategoryLabel } from "@tego/jurisdictions-loader/catalog";
import { buttonVariants, Card, Tray } from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { DeleteForm } from "../../../../components/forms/delete-form";
import { RenameForm } from "../../../../components/forms/rename-form";
import { GlossaryTerm } from "../../../../components/glossary/glossary-term";
import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { createAccountRepository } from "../../../../features/accounts/account-repository";
import { deleteAccountAction, renameAccountAction } from "../../../../features/accounts/actions";
import { AccountOwners } from "../../../../features/accounts/components/account-owners";
import { createOwnerRepository } from "../../../../features/accounts/owner-repository";
import { calculateHouseholdFractionByAccount } from "../../../../features/accounts/owner-service";
import { createBalanceRepository } from "../../../../features/balances/balance-repository";
import { UpdateBalanceForm } from "../../../../features/balances/components/update-balance-form";
import { getPositionPrincipal } from "../../../../features/balances/position-principal";
import { getProductLabel, listProductOptions } from "../../../../features/balances/product-labels";
import { ReturnsSummary } from "../../../../features/fixed-income/components/returns-summary";
import { listDepositProductOptions } from "../../../../features/fixed-income/deposit-product-options";
import { createReturnsRepository } from "../../../../features/fixed-income/returns-repository";
import {
  calculateDepositValues,
  calculateReturnsByCurrency,
  calculateReturnsInBaseCurrency,
} from "../../../../features/fixed-income/returns-service";
import { createFxRateRepository } from "../../../../features/fx/fx-rate-repository";
import { listInstitutionChoices } from "../../../../features/institutions/institution-options";
import { createInstitutionRepository } from "../../../../features/institutions/institution-repository";
import { DepositPurposeForm } from "../../../../features/insurance-coverage/components/deposit-purpose-form";
import { DepositorExclusionsForm } from "../../../../features/insurance-coverage/components/depositor-exclusions-form";
import { OwnershipCategoryForm } from "../../../../features/insurance-coverage/components/ownership-category-form";
import { SecondaryMarketForm } from "../../../../features/insurance-coverage/components/secondary-market-form";
import { createCoverageDetailRepository } from "../../../../features/insurance-coverage/coverage-detail-repository";
import { isDepositType } from "../../../../features/insurance-coverage/coverage-detail-schemas";
import { createCoverageRepository } from "../../../../features/insurance-coverage/coverage-repository";
import { listAccountInstitutions } from "../../../../features/insurance-coverage/coverage-service";
import { listOwnershipCategoryIds } from "../../../../features/insurance-coverage/evaluate-scheme-group";
import { PrivateValue } from "../../../../features/privacy/private-value";
import { deleteProductAction, renameProductAction } from "../../../../features/products/actions";
import { canHaveIssuer } from "../../../../features/products/can-have-issuer";
import { AddProductPanel } from "../../../../features/products/components/add-product-panel";
import { IssuerForm } from "../../../../features/products/components/issuer-form";
import { listStoppedDeposits } from "../../../../features/resolutions/claim-payment-service";
import { createResolutionRepository } from "../../../../features/resolutions/resolution-repository";
import { createSettlementRepository } from "../../../../features/resolutions/settlement-repository";
import { createTransferRepository } from "../../../../features/resolutions/transfer-repository";
import { formatIsoDate } from "../../../../i18n/format-iso-date";
import { formatMoney } from "../../../../i18n/format-money";
import { formatPercent } from "../../../../i18n/format-percent";
import { Link, redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type AccountPageProps = { readonly params: Promise<{ accountId: string }> };

export default async function AccountPage({ params }: AccountPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { accountId } = await params;
  const db = getDatabase();
  const account = await createAccountRepository(db).findAccount(context.value.tenantId, accountId);
  if (account === undefined) notFound();

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const env = getServerEnv();
  const today = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const jurisdictionCode = account.institution?.jurisdictionCode ?? null;
  const packCurrency =
    jurisdictionCode === null ? undefined : findPackCatalogEntry(jurisdictionCode)?.currency;
  const currencies = [
    ...new Set([packCurrency ?? env.DEFAULT_BASE_CURRENCY, env.DEFAULT_BASE_CURRENCY, "USD", "EUR"]),
  ];
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);

  const returnsRepository = createReturnsRepository(db);
  const loadCalendar = (reference: CalendarReference) => findBusinessDayCalendar(db, reference);
  const stopped = await createResolutionRepository(db).listStoppedPositions(context.value.tenantId, today);
  const depositValues = await calculateDepositValues(context.value.tenantId, {
    returns: returnsRepository,
    loadCalendar,
    frozen: stopped,
    asOf: today,
  });
  const positions = (await createBalanceRepository(db).listPositionsWithLatestBalance(context.value.tenantId))
    .filter((position) => position.accountId === account.id)
    .map((position) => ({ ...position, value: depositValues.get(position.positionId) }));

  const ownerRepository = createOwnerRepository(db);
  const owners = (await ownerRepository.listAccountOwners(context.value.tenantId)).filter(
    (owner) => owner.accountId === account.id,
  );
  const members = await ownerRepository.listMembers(context.value.tenantId);
  const householdFraction = calculateHouseholdFractionByAccount(owners).get(account.id);
  const exclusions = await createCoverageDetailRepository(db).listExclusions(context.value.tenantId);
  const coverageRepository = createCoverageRepository(db);
  const coverageAccount = (await coverageRepository.listAccounts(context.value.tenantId)).find(
    ({ accountId: id }) => id === account.id,
  );
  // The account's institution, and those that issued what's kept there: any of their schemes may apply.
  const accountInstitutions = listAccountInstitutions({
    account: { accountId: account.id, institutionId: account.institution?.id ?? null },
    positions,
    institutions: await coverageRepository.listInstitutions(context.value.tenantId),
  });
  const institutionNames = new Map(
    accountInstitutions.map(({ institutionId, name }) => [institutionId, name]),
  );
  const categoryIds =
    accountInstitutions.length === 0
      ? []
      : listOwnershipCategoryIds({
          rules: await loadInsuranceRules(db),
          institutions: accountInstitutions,
          asOf: today,
        });
  const issuers = {
    ...(await listInstitutionChoices(
      (await createInstitutionRepository(db).listVisible(context.value.tenantId)).filter(
        ({ id }) => id !== account.institution?.id,
      ),
      locale,
    )),
    accountInstitutionName: account.institution?.name ?? null,
  };

  const origins = new Map(
    (await createTransferRepository(db).listTransfers(context.value.tenantId)).map(
      (transfer) => [transfer.positionId, transfer] as const,
    ),
  );
  const baseCurrency = parseCurrencyCode(getServerEnv().DEFAULT_BASE_CURRENCY);
  const returnsInput = { tenantId: context.value.tenantId, asOf: today, accountId: account.id };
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

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{account.name}</h1>
        <p className="text-lead text-muted-foreground">
          {account.institution?.name ?? t("accounts.noInstitution")}
        </p>
      </header>

      <Tray className="mt-8 flex flex-col gap-2">
        {positions.length === 0 ? (
          <Card className="bg-brand-soft shadow-none">
            <p>{t("balances.empty")}</p>
          </Card>
        ) : (
          positions.map((position) => {
            const origin = origins.get(position.positionId);
            const currency = parseCurrencyCode(position.instrument.currency);
            const latest = position.latest;
            const principalMoney = getPositionPrincipal(position);
            const principal =
              principalMoney === undefined
                ? undefined
                : formatMoney(principalMoney, { locale: formatLocale });
            const accruedMoney =
              position.value?.accruedInterest ??
              (currency.ok && latest !== null && latest.accruedInterestAmount !== null
                ? createMoney(latest.accruedInterestAmount, currency.value)
                : undefined);
            const accrued =
              accruedMoney === undefined ? undefined : formatMoney(accruedMoney, { locale: formatLocale });
            const issuerName = institutionNames.get(position.instrument.issuerInstitutionId ?? "");
            const isDeposit = position.instrument.valuationMode === "accrual";
            const isInUnits = position.instrument.valuationMode === "market_price";
            const page = isDeposit
              ? `/positions/${position.positionId}`
              : isInUnits
                ? `/investments/${position.positionId}`
                : undefined;
            const canHavePurpose = isDepositType(position.instrument.instrumentType);
            const asOf = isDeposit
              ? parseIsoDate(stopped.get(position.positionId)?.resolutionDate ?? today)
              : latest === null
                ? undefined
                : parseIsoDate(latest.asOfDate);
            const maturity =
              position.instrument.maturityDate === null
                ? undefined
                : parseIsoDate(position.instrument.maturityDate);
            return (
              <Card key={position.positionId} className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  {page !== undefined ? (
                    <Link
                      href={page}
                      className="text-row-title font-semibold underline-offset-4 hover:underline"
                    >
                      {position.instrument.name}
                    </Link>
                  ) : (
                    <span className="text-row-title font-semibold">{position.instrument.name}</span>
                  )}
                  <span className="text-meta text-muted-foreground">
                    {getProductLabel({ ...position.instrument, language: locale, translateType })}
                  </span>
                  {issuerName === undefined ? null : (
                    <span className="text-meta text-muted-foreground">
                      {t("products.issuedBy", { institution: issuerName })}
                    </span>
                  )}
                  {maturity?.ok === true ? (
                    <span className="text-meta text-muted-foreground">
                      {t("balances.maturesOn", {
                        date: formatIsoDate(maturity.value, { locale: formatLocale }),
                      })}
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-col items-end gap-0.5 text-right">
                  {principal === undefined ? (
                    <span className="text-muted-foreground">
                      {t(isInUnits ? "investments.noPrice" : "balances.noBalance")}
                    </span>
                  ) : (
                    <PrivateValue value={principal} className="text-row-title font-semibold tabular-nums" />
                  )}
                  {accrued === undefined ? null : (
                    <span className="text-meta text-muted-foreground">
                      <GlossaryTerm termKey="accruedInterest" />{" "}
                      <PrivateValue value={accrued} className="tabular-nums" />
                    </span>
                  )}
                  {asOf?.ok === true ? (
                    <span className="text-meta text-subtle-foreground">
                      {t(isInUnits ? "investments.priceDateShort" : "balances.latest", {
                        date: formatIsoDate(asOf.value, { locale: formatLocale, dateStyle: "medium" }),
                      })}
                    </span>
                  ) : null}
                </div>
                {origin === undefined ? null : (
                  <p className="w-full text-meta text-muted-foreground">
                    {t("settlement.transfers.cameFrom", {
                      institution: origin.source.name,
                      date: formatIsoDate(origin.transferredOn, {
                        locale: formatLocale,
                        dateStyle: "medium",
                      }),
                    })}{" "}
                    <Link
                      href={`/coverage/institutions/${origin.source.institutionId}`}
                      className="underline underline-offset-4"
                    >
                      {t("settlement.open")}
                    </Link>
                  </p>
                )}
                {position.instrument.instrumentType === "claim" && account.institution !== null ? (
                  <p className="w-full text-meta text-muted-foreground">
                    {t("settlement.claimHint")}{" "}
                    <Link
                      href={`/coverage/institutions/${account.institution.id}`}
                      className="underline underline-offset-4"
                    >
                      {t("settlement.open")}
                    </Link>
                  </p>
                ) : null}
                {position.instrument.instrumentType === "claim" || isInUnits ? null : (
                  <details className="w-full">
                    <summary className="cursor-pointer text-sm font-medium text-brand-foreground">
                      {t("balances.edit")}
                    </summary>
                    <div className="mt-4 flex flex-col gap-6">
                      {isDeposit ? null : (
                        <UpdateBalanceForm
                          positionId={position.positionId}
                          isDebt={position.instrument.instrumentType === "liability"}
                          today={today}
                        />
                      )}
                      {canHaveIssuer(position.instrument.instrumentType) ? (
                        <IssuerForm
                          positionId={position.positionId}
                          issuerInstitutionId={position.instrument.issuerInstitutionId}
                          choices={issuers}
                        />
                      ) : null}
                      {canHavePurpose ? (
                        <DepositPurposeForm
                          positionId={position.positionId}
                          depositPurpose={position.depositPurpose}
                        />
                      ) : null}
                      {position.instrument.instrumentType === "time_deposit" ? (
                        <SecondaryMarketForm
                          positionId={position.positionId}
                          isSecondaryMarketAcquisition={position.isSecondaryMarketAcquisition}
                        />
                      ) : null}
                      {isDeposit ? null : (
                        <>
                          <RenameForm
                            id={position.positionId}
                            name={position.instrument.name}
                            action={renameProductAction}
                          />
                          <DeleteForm
                            id={position.positionId}
                            title={t("products.delete")}
                            hint={t("products.deleteHint")}
                            confirm={t("products.confirmDelete")}
                            action={deleteProductAction}
                          />
                        </>
                      )}
                    </div>
                  </details>
                )}
              </Card>
            );
          })
        )}
      </Tray>

      {returns.length === 0 ? null : (
        <section className="mt-8 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("deposits.returns")}</h2>
          <ReturnsSummary returns={returns} converted={converted} formatLocale={formatLocale} showCurrency />
          <p className="text-meta text-muted-foreground">{t("deposits.returnsNote")}</p>
        </section>
      )}

      <section className="mt-8">
        <AddProductPanel
          accountId={account.id}
          depositProducts={listDepositProductOptions({ jurisdictionCode, language: locale, translateType })}
          balanceProducts={listProductOptions({ jurisdictionCode, language: locale, translateType })}
          investmentProducts={listProductOptions({
            jurisdictionCode,
            language: locale,
            translateType,
            types: UNIT_INSTRUMENT_TYPES,
          })}
          currencies={currencies}
          defaultCurrency={currencies[0] ?? "USD"}
          today={today}
          issuers={issuers}
        />
      </section>

      <section className="mt-8 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("owners.title")}</h2>
        <AccountOwners
          accountId={account.id}
          owners={owners.map(({ accountOwnerId, name, householdMemberId }) => ({
            accountOwnerId,
            name,
            isHouseholdMember: householdMemberId !== null,
          }))}
          availableMembers={members.filter(
            (member) => !owners.some((owner) => owner.householdMemberId === member.householdMemberId),
          )}
          householdPart={
            householdFraction === undefined || householdFraction.equals(1)
              ? undefined
              : formatPercent(createRate(householdFraction), { locale: formatLocale })
          }
        />
        {categoryIds.length === 0 ? null : (
          <Card>
            <OwnershipCategoryForm
              accountId={account.id}
              ownershipCategory={coverageAccount?.ownershipCategory ?? null}
              categories={categoryIds.map((id) => ({
                id,
                label:
                  accountInstitutions
                    .map(({ jurisdiction }) =>
                      getOwnershipCategoryLabel({
                        jurisdictionCode: jurisdiction,
                        categoryId: id,
                        language: locale,
                      }),
                    )
                    .find((label) => label !== undefined) ?? id,
              }))}
            />
          </Card>
        )}
        {accountInstitutions.length === 0 ? null : (
          <details>
            <summary className="cursor-pointer text-sm font-medium">{t("coverageDetails.links")}</summary>
            <Card className="mt-4 flex flex-col gap-6">
              <p className="text-meta text-muted-foreground">{t("coverageDetails.linksHint")}</p>
              {accountInstitutions.flatMap(({ institutionId, name }) =>
                owners.map(({ householdMemberId, ...owner }) =>
                  householdMemberId === null ? null : (
                    <DepositorExclusionsForm
                      key={`${institutionId}/${householdMemberId}`}
                      householdMemberId={householdMemberId}
                      memberName={accountInstitutions.length === 1 ? owner.name : `${owner.name} · ${name}`}
                      institutionId={institutionId}
                      declared={exclusions
                        .filter(
                          (row) =>
                            row.householdMemberId === householdMemberId &&
                            row.institutionId === institutionId,
                        )
                        .map(({ exclusion }) => exclusion)}
                    />
                  ),
                ),
              )}
            </Card>
          </details>
        )}
      </section>
      <details className="mt-8">
        <summary className="cursor-pointer text-sm font-medium">{t("accounts.manage")}</summary>
        <Card className="mt-4 flex flex-col gap-6">
          <RenameForm id={account.id} name={account.name} action={renameAccountAction} />
          <DeleteForm
            id={account.id}
            title={t("accounts.delete")}
            hint={t("accounts.deleteHint")}
            confirm={t("accounts.confirmDelete")}
            action={deleteAccountAction}
          />
        </Card>
      </details>
      <p className="mt-6">
        <Link href="/" className={buttonVariants({ variant: "outline", size: "small" })}>
          {t("accounts.back")}
        </Link>
      </p>
    </AppShell>
  );
}
