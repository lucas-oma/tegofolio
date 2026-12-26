// SPDX-License-Identifier: AGPL-3.0-only
import { ACCOUNT_KINDS } from "@tego/core";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { NewAccountForm } from "../../../../features/accounts/components/new-account-form";
import { listInstitutionChoices } from "../../../../features/institutions/institution-options";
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
  const choices = await listInstitutionChoices(institutions.ok ? institutions.value : [], locale);

  return (
    <AppShell>
      <NewAccountForm
        {...choices}
        accountKinds={ACCOUNT_KINDS.map((kind) => ({ value: kind, label: t(`accountKinds.${kind}`) }))}
      />
    </AppShell>
  );
}
