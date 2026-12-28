// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, Decimal } from "@tego/core";
import { getContributionLabel, listContributionLimits } from "@tego/jurisdictions-loader/catalog";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { AppShell } from "../../../components/shell/app-shell";
import { getServerEnv } from "../../../env";
import { createAccountRepository } from "../../../features/accounts/account-repository";
import { createOwnerRepository } from "../../../features/accounts/owner-repository";
import {
  BirthYearForm,
  ContributionForm,
  DeleteContributionForm,
  PlanTypeForm,
  RemovePlanTypeForm,
} from "../../../features/contributions/components/contribution-forms";
import { createContributionRepository } from "../../../features/contributions/contribution-repository";
import {
  getContributionOverview,
  listLimitYears,
  type LimitUse,
} from "../../../features/contributions/contribution-service";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { PrivateValue } from "../../../features/privacy/private-value";
import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { Link, redirect } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { getBusinessDate } from "../../../server/business-date";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";

export const dynamic = "force-dynamic";

type ContributionsPageProps = {
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
};

/** How much each person can still put in this year, where there's a limit (ADR-0041 §6). */
export default async function ContributionsPage({ searchParams }: ContributionsPageProps) {
  const locale = await getLocale();
  const context = await getRequestTenantContext();
  if (!context.ok) {
    redirect({ href: "/sign-in", locale });
    return null;
  }
  const env = getServerEnv();
  const asOf = getBusinessDate({ now: new Date(), timeZone: env.BUSINESS_TIME_ZONE });
  const limits = listContributionLimits(env.ENABLED_JURISDICTIONS);
  const years = listLimitYears(limits, asOf);
  const { year: asked } = await searchParams;
  const currentYear = Number(asOf.slice(0, 4));
  const year = years.find((value) => String(value) === asked) ?? currentYear;
  const db = getDatabase();
  const [overview, accounts] = await Promise.all([
    getContributionOverview(context.value, year, {
      contributions: createContributionRepository(db),
      owners: createOwnerRepository(db),
      limits,
    }),
    createAccountRepository(db).listAccounts(context.value.tenantId),
  ]);
  const t = await getTranslations("contributions");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const planLabel = (id: string) => getContributionLabel({ kind: "planTypes", id, language: locale }) ?? id;
  const marked = new Set(overview.planAccounts.map(({ id }) => id));
  const unmarked = accounts.filter(({ id }) => !marked.has(id));
  const usesLimitByAge = limits.some(
    ({ planTypes, years: rules }) =>
      rules.some(({ ageExtras }) => ageExtras.length > 0) &&
      overview.planAccounts.some(({ planType }) => planTypes.includes(planType)),
  );

  const renderUse = ({ limitId, member, currency, room, source, entries }: LimitUse) => {
    const money = (amount: Decimal) => formatMoney(createMoney(amount, currency), { locale: formatLocale });
    const limitName =
      getContributionLabel({ kind: "contributionLimits", id: limitId, language: locale }) ?? limitId;
    return (
      <Card key={`${limitId}-${member.id}`} className="flex flex-col gap-4 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-row-title font-semibold">{limitName}</h2>
          <span className="text-muted-foreground">
            {t("personYear", { name: member.name, year: String(year) })}
          </span>
        </div>
        {room === undefined ? (
          <p className="text-uncovered-foreground">{t("unknownLimit", { year: String(year) })}</p>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                <PrivateValue
                  value={
                    room.excess.isZero()
                      ? t("left", { amount: money(room.left) })
                      : t("excess", { amount: money(room.excess) })
                  }
                  className={`font-semibold tabular-nums ${room.excess.isZero() ? "" : "text-uncovered-foreground"}`}
                />
                <PrivateValue
                  value={t("used", { used: money(room.contributed), limit: money(room.limit) })}
                  className="tabular-nums"
                />
              </p>
              <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full ${room.excess.isZero() ? "bg-brand" : "bg-uncovered"}`}
                  style={{
                    width: `${Decimal.min(room.contributed.dividedBy(room.limit), 1).times(100).toFixed(2)}%`,
                  }}
                />
              </div>
            </div>
            {room.isAgeNeeded ? <p className="text-muted-foreground">{t("ageNeeded")}</p> : null}
            {room.ageExtra.isZero() ? null : (
              <p className="text-muted-foreground">{t("ageExtra", { amount: money(room.ageExtra) })}</p>
            )}
          </>
        )}
        {entries.length === 0 ? null : (
          <ul className="flex flex-col">
            {entries.map((entry) => {
              const date = formatIsoDate(entry.contributedOn, { locale: formatLocale, dateStyle: "medium" });
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border py-3"
                >
                  <span className="flex min-w-0 flex-col">
                    <PrivateValue value={money(entry.amount)} className="font-semibold tabular-nums" />
                    <span className="text-meta text-muted-foreground">
                      {[date, entry.accountName, entry.note].filter((text) => text !== undefined).join(" · ")}
                    </span>
                  </span>
                  <DeleteContributionForm contributionId={entry.id} label={t("deleteLabel", { date })} />
                </li>
              );
            })}
          </ul>
        )}
        {source?.url === undefined ? null : (
          <p className="text-meta text-muted-foreground">
            {source.todoVerify === undefined ? null : `${t("unconfirmed")} `}
            <a
              href={source.url}
              target="_blank"
              rel="noreferrer"
              className="text-brand-foreground underline-offset-4 hover:underline"
            >
              {t("source")}
            </a>
          </p>
        )}
      </Card>
    );
  };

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
        {limits.length === 0 ? (
          <Card className="bg-brand-soft shadow-none">
            <p>{t("noLimits")}</p>
          </Card>
        ) : overview.planAccounts.length === 0 ? (
          <Card className="bg-brand-soft shadow-none">
            <p>{t("empty")}</p>
          </Card>
        ) : (
          <>
            <section className="flex flex-col gap-4">
              {years.length < 2 ? null : (
                <nav aria-label={t("years")} className="flex flex-wrap gap-4 text-sm">
                  {years.map((value) => (
                    <Link
                      key={value}
                      href={`/contributions?year=${String(value)}`}
                      aria-current={value === year ? "page" : undefined}
                      className="text-brand-foreground underline-offset-4 hover:underline aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
                    >
                      {value}
                    </Link>
                  ))}
                </nav>
              )}
              {overview.uses.map(renderUse)}
            </section>
            <section className="flex flex-col gap-4">
              <h2 className="font-serif text-insight font-medium">{t("add")}</h2>
              <Card>
                <ContributionForm
                  // Starts empty again once it's saved.
                  key={`${String(year)}-${overview.uses.flatMap(({ entries }) => entries.map(({ id }) => id)).join()}`}
                  accounts={overview.planAccounts.map(({ id, name, planType }) => ({
                    value: id,
                    label: `${name} · ${planLabel(planType)}`,
                  }))}
                  members={overview.members.map(({ id, name }) => ({ value: id, label: name }))}
                  years={years}
                  year={year}
                  today={asOf}
                />
              </Card>
            </section>
            {usesLimitByAge ? (
              <section className="flex flex-col gap-4">
                <h2 className="font-serif text-insight font-medium">{t("birthYears")}</h2>
                <Card className="flex flex-col gap-4">
                  <p className="text-sm text-muted-foreground">{t("birthYearsHint")}</p>
                  {overview.members.map(({ id, name, birthYear }) => (
                    <BirthYearForm key={id} memberId={id} name={name} birthYear={birthYear} />
                  ))}
                </Card>
              </section>
            ) : null}
          </>
        )}
        {limits.length === 0 ? null : (
          <section className="flex flex-col gap-4">
            <h2 className="font-serif text-insight font-medium">{t("accounts")}</h2>
            <Card className="flex flex-col gap-5">
              {overview.planAccounts.length === 0 ? null : (
                <ul className="flex flex-col gap-3 text-sm">
                  {overview.planAccounts.map(({ id, name, planType }) => (
                    <li key={id} className="flex flex-wrap items-center justify-between gap-3">
                      <span>
                        {t.rich("markedAccount", {
                          account: name,
                          plan: planLabel(planType),
                          b: (chunks) => <span className="font-semibold">{chunks}</span>,
                        })}
                      </span>
                      <RemovePlanTypeForm accountId={id} label={t("unmarkLabel", { account: name })} />
                    </li>
                  ))}
                </ul>
              )}
              {unmarked.length === 0 ? (
                accounts.length > 0 ? null : (
                  <p className="text-sm text-muted-foreground">{t("noAccounts")}</p>
                )
              ) : (
                <PlanTypeForm
                  key={[...marked].join()}
                  accounts={unmarked.map(({ id, name }) => ({ value: id, label: name }))}
                  planTypes={limits.flatMap(({ planTypes }) =>
                    planTypes.map((id) => ({ value: id, label: planLabel(id) })),
                  )}
                />
              )}
              <p className="text-meta text-muted-foreground">{t("accountsHint")}</p>
            </Card>
          </section>
        )}
        <ul className="flex list-disc flex-col gap-1 pl-5 text-meta text-muted-foreground">
          {(["balance", "employer", "income"] as const).map((note) => (
            <li key={note}>{t(`notes.${note}`)}</li>
          ))}
        </ul>
      </div>
    </AppShell>
  );
}
