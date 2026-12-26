// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, createRate, isInstrumentType, parseCurrencyCode, parseIsoDate } from "@tego/core";
import { Card, Tray } from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";

import { DeleteForm } from "../../../../components/forms/delete-form";
import { RenameForm } from "../../../../components/forms/rename-form";
import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { createAccountRepository } from "../../../../features/accounts/account-repository";
import { AccountOwners } from "../../../../features/accounts/components/account-owners";
import { createOwnerRepository } from "../../../../features/accounts/owner-repository";
import { calculateHouseholdFractionByAccount } from "../../../../features/accounts/owner-service";
import { createBalanceRepository } from "../../../../features/balances/balance-repository";
import {
  deletePhysicalAssetAction,
  renamePhysicalAssetAction,
} from "../../../../features/physical-assets/actions";
import { RecordValueForm } from "../../../../features/physical-assets/components/record-value-form";
import { SellAssetForm } from "../../../../features/physical-assets/components/sell-asset-form";
import { UndoSaleForm } from "../../../../features/physical-assets/components/undo-sale-form";
import { createPhysicalAssetRepository } from "../../../../features/physical-assets/physical-asset-repository";
import { getPhysicalAsset } from "../../../../features/physical-assets/physical-asset-service";
import { PrivateValue } from "../../../../features/privacy/private-value";
import { CountryForm } from "../../../../features/products/components/country-form";
import { listCountryOptions } from "../../../../features/products/country-options";
import { listPaymentProducts } from "../../../../features/resolutions/claim-payment-service";
import { createResolutionRepository } from "../../../../features/resolutions/resolution-repository";
import { formatIsoDate } from "../../../../i18n/format-iso-date";
import { formatMoney } from "../../../../i18n/format-money";
import { formatPercent } from "../../../../i18n/format-percent";
import { Link, redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type AssetPageProps = { readonly params: Promise<{ assetId: string }> };

export default async function AssetPage({ params }: AssetPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { assetId } = await params;
  if (!z.uuid().safeParse(assetId).success) notFound();
  const db = getDatabase();
  const found = await getPhysicalAsset(context.value, assetId, createPhysicalAssetRepository(db));
  if (!found.ok) notFound();
  const asset = found.value;
  const currency = parseCurrencyCode(asset.currency);
  if (!currency.ok || !isInstrumentType(asset.instrumentType)) notFound();

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const today = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const ownerRepository = createOwnerRepository(db);
  const owners = (await ownerRepository.listAccountOwners(context.value.tenantId)).filter(
    ({ accountId }) => accountId === assetId,
  );
  const members = await ownerRepository.listMembers(context.value.tenantId);
  const householdFraction = calculateHouseholdFractionByAccount(owners).get(assetId);
  const values = asset.values.map(({ asOfDate, value }) => {
    const date = parseIsoDate(asOfDate);
    return {
      asOfDate,
      date: date.ok ? formatIsoDate(date.value, { locale: formatLocale, dateStyle: "medium" }) : asOfDate,
      value: formatMoney(createMoney(value, currency.value), { locale: formatLocale }),
    };
  });
  const [latest] = values;
  const { sale } = asset;
  const accountNames = new Map(
    (await createAccountRepository(db).listAccounts(context.value.tenantId)).map(({ id, name }) => [
      id,
      name,
    ]),
  );
  const moneyProducts = listPaymentProducts(
    await createBalanceRepository(db).listPositionsWithLatestBalance(context.value.tenantId),
    await createResolutionRepository(db).listStoppedPositions(context.value.tenantId, today),
    asset.currency,
  ).map((product) => ({
    positionId: product.positionId,
    label: [product.instrument.name, accountNames.get(product.accountId)].filter(Boolean).join(" · "),
  }));
  const soldOn = parseIsoDate(asset.soldOn ?? "");

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{asset.name}</h1>
        <p className="text-lead text-muted-foreground">{t(`instrumentTypes.${asset.instrumentType}`)}</p>
      </header>

      <Tray className="mt-8 flex flex-col gap-2">
        {sale === undefined || !soldOn.ok ? null : (
          <Card className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <PrivateValue
                value={formatMoney(createMoney(sale.amount, currency.value), { locale: formatLocale })}
                className="text-insight font-semibold tabular-nums"
              />
              <span className="text-meta text-subtle-foreground">
                {t("assets.soldFor", {
                  date: formatIsoDate(soldOn.value, { locale: formatLocale, dateStyle: "medium" }),
                })}
              </span>
              {sale.moneyProduct === null ? null : (
                <span className="text-meta text-subtle-foreground">
                  {t("assets.soldMoneyTo", { product: sale.moneyProduct })}
                </span>
              )}
            </div>
            <UndoSaleForm assetId={assetId} />
          </Card>
        )}
        {latest === undefined || sale !== undefined ? null : (
          <Card className="flex flex-col gap-1">
            <PrivateValue value={latest.value} className="text-insight font-semibold tabular-nums" />
            <span className="text-meta text-subtle-foreground">
              {t("assets.valueOn", { date: latest.date })}
            </span>
          </Card>
        )}
        {sale !== undefined ? null : (
          <Card>
            <RecordValueForm assetId={assetId} today={today} />
          </Card>
        )}
        {values.length < (sale === undefined ? 2 : 1) ? null : (
          <Card className="flex flex-col gap-3">
            <h2 className="text-row-title font-semibold">{t("assets.history")}</h2>
            <ul className="flex flex-col gap-2 text-sm">
              {values.map(({ asOfDate, date, value }) => (
                <li key={asOfDate} className="flex items-baseline justify-between gap-4">
                  <span className="text-muted-foreground">{date}</span>
                  <PrivateValue value={value} className="tabular-nums" />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Tray>

      <section className="mt-8 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("owners.title")}</h2>
        <AccountOwners
          accountId={assetId}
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
      </section>

      {sale !== undefined ? null : (
        <details className="mt-8">
          <summary className="cursor-pointer text-sm font-medium">{t("assets.sell")}</summary>
          <Card className="mt-4">
            <SellAssetForm
              assetId={assetId}
              today={today}
              since={asset.openedOn}
              moneyProducts={moneyProducts}
            />
          </Card>
        </details>
      )}

      <details className="mt-8">
        <summary className="cursor-pointer text-sm font-medium">{t("assets.manage")}</summary>
        <Card className="mt-4 flex flex-col gap-6">
          <CountryForm
            positionId={asset.positionId}
            countryCode={asset.countryCode}
            countries={listCountryOptions(locale)}
          />
          <RenameForm id={assetId} name={asset.name} action={renamePhysicalAssetAction} />
          <DeleteForm
            id={assetId}
            title={t("assets.delete")}
            hint={t("products.deleteHint")}
            confirm={t("assets.confirmDelete")}
            action={deletePhysicalAssetAction}
          />
        </Card>
      </details>
    </AppShell>
  );
}
