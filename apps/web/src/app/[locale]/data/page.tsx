// SPDX-License-Identifier: AGPL-3.0-only
import { buttonVariants, Card } from "@tego/ui";
import { Download } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { DepositImport } from "../../../features/data-transfer/components/deposit-import";
import { EXPORT_FILES } from "../../../features/data-transfer/export-service";
import { MAX_IMPORT_CHARACTERS, MAX_IMPORT_ROWS } from "../../../features/data-transfer/import-service";
import { ExampleOffer } from "../../../features/example-household/components/example-offer";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { Link, redirect } from "../../../i18n/navigation";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** "Tus datos": CSV downloads of what the household entered, and the deposits import (ADR-0025). */
export default async function DataPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations("dataTransfer");
  const tApiKeys = await getTranslations("apiKeys");
  const tCopy = await getTranslations("householdCopy");
  const tHouseholds = await getTranslations("households");

  return (
    <AppShell>
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
        <p className="text-lead text-muted-foreground">{t("lead")}</p>
        <GuideLink topic="data" />
      </header>

      <section className="mt-10 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-insight font-medium">{t("export")}</h2>
          <p className="text-meta text-muted-foreground">{t("exportLead")}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {EXPORT_FILES.map((file) => (
            <Card key={file} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <h3 className="text-row-title font-semibold">{t(`files.${file}.title`)}</h3>
                <p className="text-meta text-muted-foreground">{t(`files.${file}.description`)}</p>
              </div>
              <a
                href={`/api/export/${file}?locale=${locale}`}
                download
                className={buttonVariants({
                  variant: "outline",
                  size: "small",
                  className: "mt-auto self-start",
                })}
              >
                <Download strokeWidth={1.5} aria-hidden="true" />
                {t("download")}
              </a>
            </Card>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <Card className="flex flex-col items-start gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-insight font-medium">{tCopy("title")}</h2>
            <p className="text-meta text-muted-foreground">{tCopy("lead")}</p>
          </div>
          <p className="text-sm">{tCopy("careful")}</p>
          <p className="text-meta text-muted-foreground">{tCopy("shared")}</p>
          <div className="flex flex-wrap gap-3">
            <a
              href={`/api/household-copies/${context.value.tenantId}`}
              download
              className={buttonVariants({ variant: "secondary" })}
            >
              <Download strokeWidth={1.5} aria-hidden="true" />
              {tCopy("download")}
            </a>
            <Link href="/data/households" className={buttonVariants({ variant: "outline" })}>
              {tCopy("goToLoad")}
            </Link>
          </div>
        </Card>
      </section>

      <section className="mt-10">
        <DepositImport maxCharacters={MAX_IMPORT_CHARACTERS} maxRows={MAX_IMPORT_ROWS} />
      </section>

      <section className="mt-10">
        <Card className="flex flex-col items-start gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-insight font-medium">{t("mapped.title")}</h2>
            <p className="text-meta text-muted-foreground">{t("mapped.openLead")}</p>
          </div>
          <Link href="/data/import" className={buttonVariants({ variant: "secondary" })}>
            {t("mapped.open")}
          </Link>
        </Card>
      </section>

      <section className="mt-10">
        <Card className="flex flex-col items-start gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-insight font-medium">{tApiKeys("title")}</h2>
            <p className="text-meta text-muted-foreground">{tApiKeys("lead")}</p>
          </div>
          <Link href="/data/api-keys" className={buttonVariants({ variant: "secondary" })}>
            {tApiKeys("open")}
          </Link>
        </Card>
      </section>

      <section className="mt-10">
        <Card className="flex flex-col items-start gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-insight font-medium">{tHouseholds("title")}</h2>
            <p className="text-meta text-muted-foreground">{tHouseholds("lead")}</p>
          </div>
          <Link href="/data/households" className={buttonVariants({ variant: "secondary" })}>
            {tHouseholds("manage")}
          </Link>
        </Card>
      </section>

      <section className="mt-10">
        <ExampleOffer context={context.value} />
      </section>
    </AppShell>
  );
}
