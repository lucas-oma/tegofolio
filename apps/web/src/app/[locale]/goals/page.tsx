// SPDX-License-Identifier: AGPL-3.0-only
import { createRate, Decimal } from "@tego/core";
import { buttonVariants, Card, StatusPill } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createAccountRepository } from "../../../features/accounts/account-repository";
import { DeleteGoalForm } from "../../../features/goals/components/delete-goal-form";
import { createGoalRepository } from "../../../features/goals/goal-repository";
import { getGoalOverview, type GoalSummary } from "../../../features/goals/goal-service";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { createCoverageDependencies } from "../../../features/insurance-coverage/create-coverage-dependencies";
import { PrivateValue } from "../../../features/privacy/private-value";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { formatPercent } from "../../../i18n/format-percent";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { toMessageKey } from "../../../server/domain-error-mapping";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

/** What the household saves for, and how far it is (ADR-0041 §4). */
export default async function GoalsPage() {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const t = await getTranslations();
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const asOf = getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE });
  const db = getDatabase();
  const overview = await getGoalOverview(context.value, {
    ...createCoverageDependencies(db, asOf),
    goals: createGoalRepository(db),
    accounts: createAccountRepository(db),
  });
  const percent = (fraction: Decimal) =>
    // Rounded down, so it never says 100% before it's reached.
    formatPercent(createRate(fraction.toDecimalPlaces(3, Decimal.ROUND_DOWN)), {
      locale: formatLocale,
      maximumFractionDigits: 1,
    });

  const progressOf = ({ target, annualReturn, result }: GoalSummary) => {
    if (!result.ok) {
      return (
        <div className="flex flex-col items-start gap-1">
          <p className="text-uncovered-foreground">
            {t("goals.missingRate", {
              currencies: result.missingRates.join(", "),
              currency: target.currency,
            })}
          </p>
          <Link href="/" className="text-brand-foreground underline-offset-4 hover:underline">
            {t("projection.addRate")}
          </Link>
        </div>
      );
    }
    const { saved, progress } = result;
    const rate =
      annualReturn === undefined || annualReturn.isZero()
        ? undefined
        : formatPercent(annualReturn, { locale: formatLocale, maximumFractionDigits: 4 });
    const money = (amount: Decimal) => formatMoney({ ...target, amount }, { locale: formatLocale });
    return (
      <>
        <div className="flex flex-col gap-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-4">
            <PrivateValue
              value={t("goals.savedOf", { saved: money(saved.amount), target: money(target.amount) })}
              className="font-semibold tabular-nums"
            />
            <span className="tabular-nums">{percent(progress.fraction)}</span>
          </p>
          <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${Decimal.min(progress.fraction, 1).times(100).toFixed(2)}%` }}
            />
          </div>
        </div>
        {progress.status === "reached" ? null : (
          <PrivateValue
            value={
              progress.status === "saving"
                ? t(rate === undefined ? "goals.monthly" : "goals.monthlyWithReturn", {
                    rate: rate ?? "",
                    amount: money(progress.monthlySaving),
                    remaining: money(progress.remaining),
                    count: progress.monthsLeft,
                  })
                : progress.status === "on_track"
                  ? t("goals.onTrack", { remaining: money(progress.remaining), rate: rate ?? "" })
                  : t(progress.status === "past" ? "goals.past" : "goals.underAMonth", {
                      remaining: money(progress.remaining),
                    })
            }
            className="text-sm tabular-nums"
          />
        )}
      </>
    );
  };

  return (
    <AppShell>
      <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
        {t("accounts.back")}
      </Link>
      <header className="mt-4 mb-8 flex flex-col gap-1">
        <h1 className="font-serif text-page-title font-bold">{t("goals.title")}</h1>
        <p className="text-lead text-muted-foreground">{t("goals.lead")}</p>
        <GuideLink topic="planning" />
      </header>
      {!overview.ok ? (
        <Card role="alert" className="bg-uncovered-soft text-uncovered-foreground shadow-none">
          <p>{t(toMessageKey(overview.error.code))}</p>
        </Card>
      ) : overview.value.goals.length === 0 ? (
        <Card className="bg-brand-soft shadow-none">
          <p>{t("goals.empty")}</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {overview.value.leftOut.length === 0 ? null : (
            <Card className="bg-uncovered-soft shadow-none">
              <p className="text-uncovered-foreground">
                {t("goals.leftOut", { products: overview.value.leftOut.join(", ") })}
              </p>
            </Card>
          )}
          {overview.value.goals.map((goal) => (
            <Card key={goal.id} className="flex flex-col gap-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-row-title font-semibold">{goal.name}</h2>
                {goal.result.ok && goal.result.progress.status === "reached" ? (
                  <StatusPill tone="gain">{t("goals.reached")}</StatusPill>
                ) : (
                  <span className="text-muted-foreground">
                    {t("goals.by", {
                      date: formatIsoDate(goal.targetDate, { locale: formatLocale, dateStyle: "long" }),
                    })}
                  </span>
                )}
              </div>
              {progressOf(goal)}
              <p className="text-meta text-muted-foreground">
                {goal.accountNames.length === 0
                  ? t("goals.withoutAccounts")
                  : t("goals.counts", {
                      accounts: goal.accountNames
                        .map(({ name, percent: part }) =>
                          t("goals.accountPart", {
                            account: name,
                            percent: formatPercent(createRate(part.dividedBy(100)), {
                              locale: formatLocale,
                              maximumFractionDigits: 4,
                            }),
                          }),
                        )
                        .join(" · "),
                    })}
              </p>
              <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
                <Link href={`/goals/${goal.id}`} className="font-medium text-brand-foreground">
                  {t("goals.edit")}
                </Link>
                <DeleteGoalForm goalId={goal.id} />
              </div>
            </Card>
          ))}
          <p className="text-meta text-muted-foreground">{t("goals.note")}</p>
        </div>
      )}
      <Link href="/goals/new" className={buttonVariants({ variant: "primary", className: "mt-6" })}>
        {t("goals.add")}
      </Link>
    </AppShell>
  );
}
