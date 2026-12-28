// SPDX-License-Identifier: AGPL-3.0-only
import { getTranslations } from "next-intl/server";

import { Link } from "../../../i18n/navigation";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";
import { createHouseholdRepository } from "../household-repository";
import { findHouseholdToName } from "../household-service";

/** On every screen, which household is open, so nothing is recorded in the wrong one. */
export async function HouseholdNotice() {
  const context = await getRequestTenantContext();
  if (!context.ok) return null;
  const open = await findHouseholdToName(context.value, createHouseholdRepository(getDatabase()));
  if (open === undefined) return null;
  const t = await getTranslations("households");
  return (
    <div className="mb-6 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-meta text-muted-foreground">
      <p className="min-w-0 break-words">{t("current", { name: open.name })}</p>
      <Link
        href="/data/households"
        className="font-medium text-brand-foreground underline-offset-4 hover:underline"
      >
        {t("change")}
      </Link>
    </div>
  );
}
