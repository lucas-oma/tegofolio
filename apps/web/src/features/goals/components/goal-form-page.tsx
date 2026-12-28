// SPDX-License-Identifier: AGPL-3.0-only
import { createRate, type Decimal } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { formatDecimal } from "../../../i18n/format-decimal";
import { formatPercent } from "../../../i18n/format-percent";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getDatabase } from "../../../server/database";
import { type TenantContext } from "../../../server/tenant-context";
import { createAccountRepository } from "../../accounts/account-repository";
import { createGoalRepository, type StoredGoal } from "../goal-repository";
import { listGoalAccountOptions } from "../goal-service";
import { GoalForm } from "./goal-form";

type GoalFormPageProps = {
  readonly context: TenantContext;
  /** The one to correct; a new one without it. */
  readonly goal?: StoredGoal;
};

/** The page to add or correct a goal. */
export async function GoalFormPage({ context, goal }: GoalFormPageProps) {
  const t = await getTranslations("goals");
  const locale = FORMAT_LOCALE_BY_LOCALE[await getLocale()];
  const baseCurrency = getServerEnv().DEFAULT_BASE_CURRENCY;
  const db = getDatabase();
  const options = await listGoalAccountOptions(
    context,
    { goals: createGoalRepository(db), accounts: createAccountRepository(db) },
    goal?.id,
  );
  const number = (value: Decimal) => formatDecimal(value, { locale, maximumFractionDigits: 10 });
  const percents = new Map(goal?.accounts.map(({ accountId, percent }) => [accountId, percent]));
  const currency = goal?.target.currency ?? baseCurrency;
  return (
    <AppShell>
      <Link href="/goals" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <h1 className="mt-4 font-serif text-page-title font-bold">
        {t(goal === undefined ? "newTitle" : "editTitle")}
      </h1>
      <Card className="mt-8">
        <GoalForm
          initial={{
            goalId: goal?.id,
            name: goal?.name ?? "",
            targetAmount: goal === undefined ? "" : number(goal.target.amount),
            currency,
            targetDate: goal?.targetDate ?? "",
            annualReturn: goal?.annualReturn === undefined ? "" : number(goal.annualReturn.times(100)),
          }}
          currencies={[...new Set([currency, baseCurrency, "USD", "EUR"])]}
          accounts={options.map(({ accountId, name, institutionName, freePercent }) => {
            const percent = percents.get(accountId);
            return {
              accountId,
              label:
                institutionName === undefined
                  ? name
                  : t("accountAt", { account: name, institution: institutionName }),
              percent: percent === undefined ? "" : number(percent),
              free: formatPercent(createRate(freePercent.dividedBy(100)), {
                locale,
                maximumFractionDigits: 4,
              }),
            };
          })}
        />
      </Card>
    </AppShell>
  );
}
