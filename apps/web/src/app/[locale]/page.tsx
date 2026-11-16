// SPDX-License-Identifier: AGPL-3.0-only
import { headers } from "next/headers";
import { getLocale, getTranslations } from "next-intl/server";

import { LocaleSwitcher } from "../../components/locale-switcher";
import { SignOutButton } from "../../features/auth/components/sign-out-button";
import { createHouseholdRepository } from "../../features/households/household-repository";
import { getCurrentHousehold } from "../../features/households/household-service";
import { redirect } from "../../i18n/navigation";
import { getAuth } from "../../server/auth/get-auth";
import { getDatabase } from "../../server/database";
import { toMessageKey } from "../../server/domain-error-mapping";
import { resolveTenantContext } from "../../server/tenant-context";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const locale = await getLocale();
  const t = await getTranslations();
  const households = createHouseholdRepository(getDatabase());
  const context = await resolveTenantContext({ auth: getAuth(), households, headers: await headers() });

  if (!context.ok) {
    if (context.error.code === "unauthenticated") {
      redirect({ href: "/sign-in", locale });
    }
    return (
      <main>
        <p role="alert">{t(toMessageKey(context.error.code))}</p>
        <SignOutButton />
      </main>
    );
  }

  const household = await getCurrentHousehold(context.value, households);

  return (
    <main>
      <h1>{t("home.title")}</h1>
      <p>{t("home.greeting", { name: context.value.userName })}</p>
      {household.ok ? <p>{t("home.household", { name: household.value.name })}</p> : null}
      <p>{t("home.emptyState")}</p>
      <LocaleSwitcher />
      <SignOutButton />
    </main>
  );
}
