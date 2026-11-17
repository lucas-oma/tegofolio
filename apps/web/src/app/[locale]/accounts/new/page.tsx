// SPDX-License-Identifier: AGPL-3.0-only
import { ACCOUNT_KINDS, INSTITUTION_TYPES } from "@tego/core";
import { PACK_CATALOG } from "@tego/jurisdictions-loader/catalog";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { NewAccountForm } from "../../../../features/accounts/components/new-account-form";
import { createInstitutionRepository } from "../../../../features/institutions/institution-repository";
import { listInstitutions } from "../../../../features/institutions/institution-service";
import { redirect } from "../../../../i18n/navigation";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

export default async function NewAccountPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations();
  const institutions = await listInstitutions(context.value, createInstitutionRepository(getDatabase()));
  const countryNames = new Intl.DisplayNames([locale], { type: "region" });

  return (
    <AppShell>
      <NewAccountForm
        institutions={(institutions.ok ? institutions.value : []).map((institution) => ({
          value: institution.id,
          label: `${institution.name} · ${t(`institutionTypes.${institution.type}`)}`,
        }))}
        institutionTypes={INSTITUTION_TYPES.map((type) => ({
          value: type,
          label: t(`institutionTypes.${type}`),
        }))}
        accountKinds={ACCOUNT_KINDS.map((kind) => ({ value: kind, label: t(`accountKinds.${kind}`) }))}
        jurisdictions={PACK_CATALOG.map(({ code }) => ({
          value: code,
          label: countryNames.of(code.toUpperCase()) ?? code,
        }))}
      />
    </AppShell>
  );
}
