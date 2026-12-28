// SPDX-License-Identifier: AGPL-3.0-only
import { getLocale } from "next-intl/server";

import { GoalFormPage } from "../../../../features/goals/components/goal-form-page";
import { redirect } from "../../../../i18n/navigation";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** Adds a goal (ADR-0041 §4). */
export default async function NewGoalPage() {
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale: await getLocale() });
    return null;
  }
  return <GoalFormPage context={context.value} />;
}
