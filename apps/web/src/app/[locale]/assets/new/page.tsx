// SPDX-License-Identifier: AGPL-3.0-only
import { PHYSICAL_ASSET_TYPES } from "@tego/core";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { AddAssetForm } from "../../../../features/physical-assets/components/add-asset-form";
import { redirect } from "../../../../i18n/navigation";
import { getBusinessDate } from "../../../../server/business-date";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

export default async function NewAssetPage() {
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale: await getLocale() });
    return null;
  }
  const t = await getTranslations("instrumentTypes");
  const env = getServerEnv();
  return (
    <AppShell>
      <AddAssetForm
        types={PHYSICAL_ASSET_TYPES.map((type) => ({ value: type, label: t(type) }))}
        currencies={[...new Set([env.DEFAULT_BASE_CURRENCY, "USD", "EUR"])]}
        today={getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE })}
      />
    </AppShell>
  );
}
