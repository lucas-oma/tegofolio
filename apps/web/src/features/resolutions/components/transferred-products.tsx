// SPDX-License-Identifier: AGPL-3.0-only
import { Card, Tray } from "@tego/ui";
import { getLocale, getTranslations } from "next-intl/server";

import { formatIsoDate } from "../../../i18n/format-iso-date";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";
import { type TransferredProduct } from "../transfer-repository";
import { TransferProductsForm } from "./transfer-products-form";
import { UndoTransferForm } from "./undo-entry-form";

type TransferredProductsProps = Parameters<typeof TransferProductsForm>[0] & {
  readonly transfers: readonly TransferredProduct[];
};

/** Products that moved from a failed institution to another one, and the form to move more. */
export async function TransferredProducts({ transfers, ...form }: TransferredProductsProps) {
  const locale = await getLocale();
  const t = await getTranslations("settlement.transfers");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[locale];
  return (
    <section className="mt-8 flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="font-serif text-insight font-medium">{t("title")}</h2>
        <p className="text-meta text-muted-foreground">{t("lead")}</p>
      </div>
      {transfers.length === 0 ? null : (
        <Tray className="flex flex-col gap-2">
          {transfers.map(({ positionId, name, acquirerName, transferredOn }) => (
            <Card key={positionId} className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-row-title font-semibold">{name}</span>
                <span className="text-meta text-muted-foreground">
                  {t("movedTo", {
                    institution: acquirerName,
                    date: formatIsoDate(transferredOn, { locale: formatLocale, dateStyle: "medium" }),
                  })}
                </span>
              </div>
              <UndoTransferForm positionId={positionId} />
            </Card>
          ))}
        </Tray>
      )}
      {form.products.length === 0 ? null : (
        <Card>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-brand-foreground">
              {t("moveProducts")}
            </summary>
            <TransferProductsForm {...form} />
          </details>
        </Card>
      )}
    </section>
  );
}
