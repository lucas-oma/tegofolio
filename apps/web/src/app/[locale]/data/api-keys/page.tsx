// SPDX-License-Identifier: AGPL-3.0-only
import { Card, StatusPill } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { DeleteForm } from "../../../../components/forms/delete-form";
import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { deleteApiKeyAction } from "../../../../features/api-keys/actions";
import { createApiKeyRepository } from "../../../../features/api-keys/api-key-repository";
import { CreateApiKeyForm } from "../../../../features/api-keys/components/create-api-key-form";
import { GuideLink } from "../../../../features/guide/components/guide-link";
import { createHouseholdRepository } from "../../../../features/households/household-repository";
import { getCurrentHousehold } from "../../../../features/households/household-service";
import { formatIsoDate } from "../../../../i18n/format-iso-date";
import { redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { API_KEY_PREFIX, API_KEY_REQUESTS_PER_MINUTE } from "../../../../server/auth/create-auth";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** Keys that let other programs read the household's data (ADR-0040 §1). */
export default async function ApiKeysPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations("apiKeys");
  const env = getServerEnv();
  const db = getDatabase();
  const household = await getCurrentHousehold(context.value, createHouseholdRepository(db));
  const apiKeys = await createApiKeyRepository(db).listApiKeys(context.value.tenantId, context.value.userId);
  const now = new Date();
  const formatDay = (instant: Date) =>
    formatIsoDate(getBusinessDate({ now: instant, timeZone: env.BUSINESS_TIME_ZONE }), {
      locale: FORMAT_LOCALE_BY_LOCALE[locale],
      dateStyle: "medium",
    });
  const example = `curl -H "Authorization: Bearer ${API_KEY_PREFIX}…" ${env.APP_URL}/api/v1/net-worth`;

  return (
    <AppShell>
      <header className="flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
        <p className="text-lead text-muted-foreground">{t("lead")}</p>
        <GuideLink topic="data" />
      </header>

      <section className="mt-10">
        <CreateApiKeyForm householdName={household.ok ? household.value.name : ""} />
      </section>

      <section className="mt-10 flex flex-col gap-4">
        <h2 className="font-serif text-insight font-medium">{t("list")}</h2>
        {apiKeys.length === 0 ? <p className="text-muted-foreground">{t("empty")}</p> : null}
        <ul className="flex flex-col gap-4">
          {apiKeys.map(({ id, name, start, access, createdAt, expiresAt, lastUsedAt }) => {
            const isExpired = expiresAt !== null && expiresAt <= now;
            return (
              <li key={id}>
                <Card className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-row-title font-semibold">{name}</h3>
                    <StatusPill tone={access === "read" ? "neutral" : "uncovered"}>
                      {t(`accessLabels.${access}`)}
                    </StatusPill>
                  </div>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-meta text-muted-foreground">
                    <li>{t("start", { start })}</li>
                    <li>{t("created", { date: formatDay(createdAt) })}</li>
                    {expiresAt === null ? null : (
                      <li>{t(isExpired ? "expired" : "expires", { date: formatDay(expiresAt) })}</li>
                    )}
                    <li>
                      {lastUsedAt === null ? t("neverUsed") : t("lastUsed", { date: formatDay(lastUsedAt) })}
                    </li>
                  </ul>
                  <DeleteForm
                    id={id}
                    title={t("delete")}
                    hint={t("deleteHint")}
                    confirm={t("deleteConfirm")}
                    action={deleteApiKeyAction}
                  />
                </Card>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-10 flex flex-col gap-3">
        <h2 className="font-serif text-insight font-medium">{t("use")}</h2>
        <p className="text-muted-foreground">
          {t("limit", { count: API_KEY_REQUESTS_PER_MINUTE })} {t("useLead")}
        </p>
        <pre className="overflow-x-auto rounded-md bg-muted p-4 font-mono text-sm">
          <code>{example}</code>
        </pre>
        <a
          href="/api/v1/openapi.json"
          className="self-start font-medium text-brand-foreground underline-offset-4 hover:underline"
        >
          {t("useDocs")}
        </a>
      </section>
    </AppShell>
  );
}
