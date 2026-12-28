// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";

import { GoalFormPage } from "../../../../features/goals/components/goal-form-page";
import { createGoalRepository } from "../../../../features/goals/goal-repository";
import { redirect } from "../../../../i18n/navigation";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type EditGoalPageProps = { readonly params: Promise<{ goalId: string }> };

/** Corrects a goal. */
export default async function EditGoalPage({ params }: EditGoalPageProps) {
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale: await getLocale() });
    return null;
  }
  const { goalId } = await params;
  const goals = await createGoalRepository(getDatabase()).listGoals(context.value.tenantId);
  const goal = goals.find(({ id }) => id === goalId);
  if (goal === undefined) notFound();
  return <GoalFormPage context={context.value} goal={goal} />;
}
