// SPDX-License-Identifier: AGPL-3.0-only
import { findEffectiveStatusEvent, isZeroMoney, type Money } from "@tego/core";
import { findPackCatalogEntry } from "@tego/jurisdictions-loader/catalog";
import { Card, StatusPill, Tray } from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";

import { AppShell } from "../../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../../env";
import { createAccountRepository } from "../../../../../features/accounts/account-repository";
import { createBalanceRepository } from "../../../../../features/balances/balance-repository";
import { GuideLink } from "../../../../../features/guide/components/guide-link";
import { createInstitutionRepository } from "../../../../../features/institutions/institution-repository";
import { getHouseholdCoverage } from "../../../../../features/insurance-coverage/coverage-service";
import { createCoverageDependencies } from "../../../../../features/insurance-coverage/create-coverage-dependencies";
import { MarkStatusForm } from "../../../../../features/resolutions/components/mark-status-form";
import { PayoutStages } from "../../../../../features/resolutions/components/payout-stages";
import { RetractStatusForm } from "../../../../../features/resolutions/components/retract-status-form";
import { SettleForm } from "../../../../../features/resolutions/components/settle-form";
import { SettledClaimsList } from "../../../../../features/resolutions/components/settled-claims";
import { TransferredProducts } from "../../../../../features/resolutions/components/transferred-products";
import { UndoSettlementForm } from "../../../../../features/resolutions/components/undo-settlement-form";
import { createPayoutStageRepository } from "../../../../../features/resolutions/payout-stage-repository";
import { listPayoutStages } from "../../../../../features/resolutions/payout-stage-service";
import { createResolutionRepository } from "../../../../../features/resolutions/resolution-repository";
import { createSettlementRepository } from "../../../../../features/resolutions/settlement-repository";
import {
  getSettlementProposal,
  listSettlementSummaries,
} from "../../../../../features/resolutions/settlement-service";
import { createTransferRepository } from "../../../../../features/resolutions/transfer-repository";
import { formatDecimal } from "../../../../../i18n/format-decimal";
import { formatIsoDate } from "../../../../../i18n/format-iso-date";
import { formatMoney } from "../../../../../i18n/format-money";
import { Link, redirect } from "../../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../../i18n/routing";
import { getBusinessDate } from "../../../../../server/business-date";
import { getDatabase } from "../../../../../server/database";
import { getRequestTenantContext } from "../../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type InstitutionPageProps = { readonly params: Promise<{ institutionId: string }> };

/** An institution's status for the household, its history, and a form to mark a failure (ADR-0028 §2). */
export default async function InstitutionPage({ params }: InstitutionPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { tenantId } = context.value;
  const institutionId = z.uuid().safeParse((await params).institutionId);
  if (!institutionId.success) notFound();
  const db = getDatabase();
  const institutions = await createInstitutionRepository(db).listVisible(tenantId);
  const institution = institutions.find(({ id }) => id === institutionId.data);
  if (institution === undefined) notFound();

  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const env = getServerEnv();
  const today = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const records = await createResolutionRepository(db).listStatusRecords(tenantId, institution.id);
  const status = findEffectiveStatusEvent(records, today)?.status ?? "active";
  const quoteCurrency =
    findPackCatalogEntry(institution.jurisdictionCode)?.currency ?? env.DEFAULT_BASE_CURRENCY;
  const accountIds = new Set(
    (await createAccountRepository(db).listAccounts(tenantId))
      .filter((account) => account.institution?.id === institution.id)
      .map(({ id }) => id),
  );
  const positions = await createBalanceRepository(db).listPositionsWithLatestBalance(tenantId);
  const foreignCurrencies = [
    ...new Set(
      positions
        .filter(({ accountId }) => accountIds.has(accountId))
        .map(({ instrument }) => instrument.currency),
    ),
  ].filter((currency) => currency !== quoteCurrency);

  const coverageDependencies = createCoverageDependencies(db, today);
  const coverage = await getHouseholdCoverage(context.value, coverageDependencies);
  const proposal = coverage.ok
    ? await getSettlementProposal(context.value, coverage.value, institution.id, coverageDependencies)
    : undefined;
  const settlement = (
    await listSettlementSummaries(context.value, {
      settlements: createSettlementRepository(db),
      resolutions: coverageDependencies.resolutions,
      asOf: today,
    })
  ).find((entry) => entry.institutionId === institution.id);
  const resolution = (await coverageDependencies.resolutions.listResolutions(tenantId, today)).find(
    (entry) => entry.institutionId === institution.id,
  );
  const transfers = (await createTransferRepository(db).listTransfers(tenantId)).filter(
    ({ source, isFromClaim }) => source.institutionId === institution.id && !isFromClaim,
  );
  const frozen = coverage.ok ? coverage.value.frozen : undefined;
  const movable = positions
    .filter(({ positionId }) => frozen?.get(positionId)?.institutionId === institution.id)
    .map(({ positionId, instrument }) => ({
      positionId,
      name: instrument.name,
      isDebt: instrument.instrumentType === "liability",
    }));
  const acquirers = institutions
    .filter(({ id }) => id !== institution.id)
    .map(({ id, name }) => ({ id, name }));
  const typed = ({ amount }: Money) => formatDecimal(amount, { locale: formatLocale });

  return (
    <AppShell>
      <Link href="/coverage" className="text-meta text-brand-foreground underline underline-offset-4">
        {t("whatIf.back")}
      </Link>
      <header className="mt-3 flex flex-col items-start gap-2">
        <h1 className="font-serif text-page-title font-bold">{institution.name}</h1>
        <StatusPill tone={status === "active" ? "covered" : "uncovered"}>
          {t(`institutionStatuses.${status}`)}
        </StatusPill>
        <GuideLink topic="failures" />
      </header>

      {settlement === undefined ? null : (
        <section className="mt-8 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("settlement.settledTitle")}</h2>
          <Card className="flex flex-col gap-4">
            <p className="text-meta text-muted-foreground">{t("settlement.settledLead")}</p>
            {settlement.isFailureInForce ? null : (
              <p className="text-sm text-uncovered-foreground">{t("settlement.notInForce")}</p>
            )}
            {proposal?.ok === true ? (
              <p className="text-sm text-uncovered-foreground">{t("settlement.moreProducts")}</p>
            ) : null}
            <SettledClaimsList
              settlement={settlement}
              positions={positions}
              stopped={await coverageDependencies.resolutions.listStoppedPositions(tenantId, today)}
              today={today}
              acquirers={acquirers}
              acquirerId={resolution?.acquirerInstitutionId}
            />
            <div className="flex flex-col gap-1 text-sm">
              <h3 className="font-semibold">{t("settlement.closed")}</h3>
              <ul className="flex flex-col gap-1">
                {settlement.closed.map(({ positionId, name, hasPage }) => (
                  <li key={positionId}>
                    {hasPage ? (
                      <Link href={`/positions/${positionId}`} className="underline underline-offset-4">
                        {name}
                      </Link>
                    ) : (
                      name
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <UndoSettlementForm settlementId={settlement.settlementId} />
          </Card>
        </section>
      )}

      {settlement === undefined && proposal?.ok === true ? (
        <section className="mt-8 flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-insight font-medium">{t("settlement.title")}</h2>
            <p className="text-meta text-muted-foreground">{t("settlement.lead")}</p>
          </div>
          <Card>
            <SettleForm
              institutionId={institution.id}
              positionIds={proposal.value.positionIds}
              shares={proposal.value.shares.map((share) => ({
                householdMemberId: share.householdMemberId,
                ownerName: share.ownerName,
                currency: share.currency,
                insured: typed(share.insured),
                netted: typed(share.netted),
                claim: typed(share.claim),
                debt:
                  share.debt === undefined || isZeroMoney(share.debt)
                    ? null
                    : formatMoney(share.debt, { locale: formatLocale }),
              }))}
            />
          </Card>
        </section>
      ) : null}
      {proposal?.ok === false && proposal.error.code === "settlement_incomplete" ? (
        <Card className="mt-8 bg-uncovered-soft text-uncovered-foreground shadow-none">
          <p>{t("errors.settlement_incomplete")}</p>
        </Card>
      ) : null}

      {transfers.length === 0 && movable.length === 0 ? null : (
        <TransferredProducts
          transfers={transfers}
          institutionId={institution.id}
          resolutionDate={resolution?.resolutionDate ?? today}
          today={today}
          acquirers={acquirers}
          acquirerId={resolution?.acquirerInstitutionId ?? ""}
          products={movable}
        />
      )}

      {status === "in_resolution" ? (
        <PayoutStages
          institutionId={institution.id}
          currency={quoteCurrency}
          today={today}
          stages={await listPayoutStages(context.value, institution.id, settlement, {
            ...coverageDependencies,
            stages: createPayoutStageRepository(db),
            settlements: createSettlementRepository(db),
            asOf: today,
          })}
        />
      ) : null}

      {records.length === 0 ? null : (
        <section className="mt-8 flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("resolutions.history")}</h2>
          <Tray className="flex flex-col gap-2">
            {[...records].reverse().map((record) => (
              <Card key={record.eventId} className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="text-row-title font-semibold">
                    {t(`institutionStatuses.${record.status}`)}
                  </span>
                  <span className="text-meta text-muted-foreground">
                    {t(record.isOfficial ? "resolutions.official" : "resolutions.own", {
                      date: formatIsoDate(record.effectiveDate, {
                        locale: formatLocale,
                        dateStyle: "medium",
                      }),
                    })}
                  </span>
                </div>
                {record.isOfficial ? null : <RetractStatusForm eventId={record.eventId} />}
              </Card>
            ))}
          </Tray>
        </section>
      )}

      <section className="mt-8 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-insight font-medium">{t("resolutions.form.title")}</h2>
          <p className="text-meta text-muted-foreground">{t("resolutions.form.lead")}</p>
        </div>
        <Card>
          <MarkStatusForm
            institutionId={institution.id}
            today={today}
            acquirers={acquirers}
            quoteCurrency={quoteCurrency}
            foreignCurrencies={foreignCurrencies}
          />
        </Card>
      </section>
    </AppShell>
  );
}
