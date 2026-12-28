// SPDX-License-Identifier: AGPL-3.0-only
import { parseCurrencyCode, toPercent, type Decimal } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../../components/shell/app-shell";
import { getServerEnv } from "../../../../env";
import { createCalendarRepository } from "../../../../features/fixed-income/calendar-repository";
import { GuideLink } from "../../../../features/guide/components/guide-link";
import { createCoverageDependencies } from "../../../../features/insurance-coverage/create-coverage-dependencies";
import { ProjectionStartView } from "../../../../features/projection/components/projection-start-view";
import { describeRecentInflation } from "../../../../features/projection/describe-inflation";
import {
  DeleteRetirementPlanForm,
  RetirementPlanForm,
} from "../../../../features/retirement/components/retirement-plan-form";
import { RetirementResult } from "../../../../features/retirement/components/retirement-result";
import { createRetirementPlanRepository } from "../../../../features/retirement/retirement-plan-repository";
import { isPlanOver, simulateRetirementPlan } from "../../../../features/retirement/retirement-plan-service";
import { formatDecimal } from "../../../../i18n/format-decimal";
import { Link, redirect } from "../../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../../i18n/routing";
import { getBusinessDate } from "../../../../server/business-date";
import { getDatabase } from "../../../../server/database";
import { getRequestTenantContext } from "../../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** How often the household's money would last through retirement (ADR-0041 §5). */
export default async function RetirementSimulatorPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const env = getServerEnv();
  const baseCurrency = parseCurrencyCode(env.DEFAULT_BASE_CURRENCY);
  if (!baseCurrency.ok) throw new Error("DEFAULT_BASE_CURRENCY isn't a currency");
  const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const plan = await createRetirementPlanRepository(db).findPlan(context.value.tenantId);
  const isOver = plan !== undefined && isPlanOver(plan, asOf);
  const outlook =
    plan === undefined || isOver
      ? undefined
      : await simulateRetirementPlan(context.value, plan, {
          ...createCoverageDependencies(db, asOf),
          calendar: createCalendarRepository(db),
        });
  const currency = plan?.currency ?? baseCurrency.value;
  const t = await getTranslations("retirementPlan");
  const number = (value: Decimal | undefined) =>
    value === undefined || value.isZero()
      ? ""
      : formatDecimal(value, { locale: FORMAT_LOCALE_BY_LOCALE[locale], maximumFractionDigits: 10 });

  return (
    <AppShell>
      <Link href="/retirement" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <header className="mt-4 mb-8 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
        <p className="text-lead text-muted-foreground">{t("lead")}</p>
        <GuideLink topic="planning" />
      </header>
      <div className="flex flex-col gap-10">
        {outlook === undefined ? null : (
          <ProjectionStartView start={outlook.start}>
            {() =>
              plan === undefined || outlook.simulation === undefined ? null : (
                <RetirementResult
                  simulation={outlook.simulation}
                  currency={plan.currency}
                  retirementYear={plan.retirementYear}
                  lastYear={plan.lastYear}
                />
              )
            }
          </ProjectionStartView>
        )}
        <section className="flex flex-col gap-4">
          <h2 className="font-serif text-insight font-medium">{t("plan")}</h2>
          {isOver ? <p className="text-sm text-uncovered-foreground">{t("over")}</p> : null}
          <Card>
            <RetirementPlanForm
              currency={currency}
              inflationFact={await describeRecentInflation(currency, asOf)}
              initial={{
                retirementYear: plan === undefined ? "" : String(plan.retirementYear),
                lastYear: plan === undefined ? "" : String(plan.lastYear),
                yearlySpending: number(plan?.yearlySpending),
                yearlyIncome: number(plan?.yearlyIncome),
                monthlySaving: number(plan?.monthlySaving),
                annualReturn: number(plan && toPercent(plan.annualReturn)),
                annualVolatility: number(plan && toPercent(plan.annualVolatility)),
                inflation: number(plan && toPercent(plan.inflation)),
              }}
            />
          </Card>
          {plan === undefined ? null : <DeleteRetirementPlanForm />}
        </section>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-meta text-muted-foreground">
          {(["futures", "deposits", "yearly", "property", "taxes"] as const).map((note) => (
            <li key={note}>{t(`notes.${note}`)}</li>
          ))}
        </ul>
      </div>
    </AppShell>
  );
}
