// SPDX-License-Identifier: AGPL-3.0-only
import { Card } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { type OwnOnlyCoverage } from "../../insurance-coverage/coverage-service";
import { PrivateValue } from "../../privacy/private-value";
import { OwnCoveredLines } from "./own-covered-lines";

/** Money whose official coverage is unknown, but that the household's own coverage reaches. */
export async function OwnOnlyCard({ entry }: { readonly entry: OwnOnlyCoverage }) {
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[await getLocale()];
  const t = await getTranslations("ownCoverage");
  return (
    <Card className="flex flex-col gap-3 text-sm">
      <h3 className="text-row-title font-semibold">{entry.name}</h3>
      <p className="text-muted-foreground">{t("unknownOfficial")}</p>
      <p className="font-medium">{entry.ownerName}</p>
      <p className="flex items-baseline justify-between gap-4">
        <span className="text-muted-foreground">{t("total")}</span>
        <PrivateValue
          value={formatMoney(entry.total, { locale: formatLocale })}
          className="font-semibold tabular-nums"
        />
      </p>
      <OwnCoveredLines own={entry.own} />
    </Card>
  );
}
