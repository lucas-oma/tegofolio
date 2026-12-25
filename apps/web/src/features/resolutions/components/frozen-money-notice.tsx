// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { formatMoney } from "../../../i18n/format-money";
import { Link } from "../../../i18n/navigation";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { type FrozenInstitution } from "../../insurance-coverage/frozen-money";
import { PrivateValue } from "../../privacy/private-value";

/** How net worth counts the money at each failed institution, and what's left to claim. */
export async function FrozenMoneyNotice({ frozen }: { readonly frozen: readonly FrozenInstitution[] }) {
  const locale = await getLocale();
  const t = await getTranslations("resolutions");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  const amounts = (values: readonly Money[]) => (
    <PrivateValue
      value={values.map((value) => formatMoney(value, { locale: formatLocale })).join(" + ")}
      className="font-semibold tabular-nums"
    />
  );
  return frozen.map(({ name, resolution, isComplete, insured, netted, toClaim }) => (
    <Card
      key={resolution.eventId}
      className="mt-2 flex flex-col gap-2 bg-uncovered-soft text-sm text-uncovered-foreground shadow-none"
    >
      <p className="font-semibold">
        {t("failedOn", {
          institution: name,
          date: formatIsoDate(resolution.resolutionDate, { locale: formatLocale, dateStyle: "medium" }),
        })}
      </p>
      {isComplete ? (
        <dl className="flex flex-col gap-1">
          {[
            { key: "insured" as const, values: insured },
            { key: "netted" as const, values: netted },
            { key: "toClaim" as const, values: toClaim },
          ].map(({ key, values }) =>
            values.length === 0 ? null : (
              <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-4">
                <dt>{t(`notice.${key}`)}</dt>
                <dd>{amounts(values)}</dd>
              </div>
            ),
          )}
        </dl>
      ) : null}
      <p>{t(isComplete ? "notice.estimate" : "notice.incomplete")}</p>
      <Link
        href={`/coverage/institutions/${resolution.institutionId}`}
        className="self-start underline underline-offset-4"
      >
        {t("notice.open")}
      </Link>
    </Card>
  ));
}
