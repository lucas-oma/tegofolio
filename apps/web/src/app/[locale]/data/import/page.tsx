// SPDX-License-Identifier: AGPL-3.0-only
import { COUPON_FREQUENCIES, UNIT_INSTRUMENT_TYPES, type InstrumentType } from "@tego/core";
import { findPackCatalogEntry } from "@tego/jurisdictions-loader/catalog";
import { buttonVariants, Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { createAccountRepository } from "../../../../features/accounts/account-repository";
import { listProductOptions } from "../../../../features/balances/product-labels";
import { MappedImport } from "../../../../features/data-transfer/components/mapped-import";
import { ENTRY_WORDS, type ImportKind } from "../../../../features/data-transfer/import-fields";
import { type ImportChoices } from "../../../../features/data-transfer/import-mapping";
import { MAX_IMPORT_CHARACTERS, MAX_IMPORT_ROWS } from "../../../../features/data-transfer/import-service";
import { createImportTemplateRepository } from "../../../../features/data-transfer/import-template-repository";
import { listDepositProductOptions } from "../../../../features/fixed-income/deposit-product-options";
import { GuideLink } from "../../../../features/guide/components/guide-link";
import { Link, redirect } from "../../../../i18n/navigation";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** Options offered for any of the household's accounts, each one once. */
const mergeOptions = <Option extends { readonly value: string }>(lists: readonly (readonly Option[])[]) => [
  ...new Map(lists.flat().map((option) => [option.value, option])).values(),
];

/** Imports the CSV of any bank or broker (ADR-0039). */
export default async function ImportPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const { tenantId } = context.value;
  const db = getDatabase();
  const t = await getTranslations();
  const accounts = await createAccountRepository(db).listAccounts(tenantId);
  const templates = await createImportTemplateRepository(db).listTemplates(tenantId);

  const jurisdictionCodes = [
    ...new Set(accounts.map(({ institution }) => institution?.jurisdictionCode ?? null)),
  ];
  const { DEFAULT_BASE_CURRENCY } = getServerEnv();
  const currencies = new Set([
    ...jurisdictionCodes.flatMap((code) =>
      code === null ? [] : (findPackCatalogEntry(code)?.currency ?? []),
    ),
    DEFAULT_BASE_CURRENCY,
    "USD",
    "EUR",
  ]);
  const translateType = (type: InstrumentType) => t(`instrumentTypes.${type}`);
  const shared = {
    account: accounts.map(({ id, name }) => ({ value: id, label: name })),
    currency: [...currencies].map((code) => ({ value: code, label: code })),
  };
  const choicesByKind: Record<ImportKind, ImportChoices> = {
    investment_entries: {
      ...shared,
      type: ENTRY_WORDS.map((value) => ({
        value,
        label: value === "ignore" ? t("dataTransfer.mapped.ignore") : t(`investments.entryTypes.${value}`),
      })),
    },
    investments: {
      ...shared,
      product: mergeOptions(
        jurisdictionCodes.map((jurisdictionCode) =>
          listProductOptions({
            jurisdictionCode,
            language: locale,
            translateType,
            types: UNIT_INSTRUMENT_TYPES,
          }),
        ),
      ).map(({ value, label }) => ({ value, label })),
    },
    deposits: {
      ...shared,
      product: mergeOptions(
        jurisdictionCodes.map((jurisdictionCode) =>
          listDepositProductOptions({ jurisdictionCode, language: locale, translateType }),
        ),
      ).map(({ value, label }) => ({ value, label })),
      coupon_frequency: COUPON_FREQUENCIES.map((value) => ({
        value,
        label: t(`deposits.frequencies.${value}`),
      })),
    },
  };

  return (
    <AppShell>
      <header className="flex flex-col gap-1">
        <Link href="/data" className="text-sm underline underline-offset-4">
          {t("dataTransfer.mapped.back")}
        </Link>
        <h1 className="font-serif text-page-title font-bold">{t("dataTransfer.mapped.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("dataTransfer.mapped.lead")}</p>
        <GuideLink topic="data" />
      </header>
      <section className="mt-10">
        {accounts.length === 0 ? (
          <Card className="flex flex-col gap-4">
            <p>{t("dataTransfer.mapped.noAccounts")}</p>
            <Link href="/accounts/new" className={buttonVariants({ className: "self-start" })}>
              {t("accounts.add")}
            </Link>
          </Card>
        ) : (
          <MappedImport
            maxCharacters={MAX_IMPORT_CHARACTERS}
            maxRows={MAX_IMPORT_ROWS}
            choicesByKind={choicesByKind}
            templates={templates}
          />
        )}
      </section>
    </AppShell>
  );
}
