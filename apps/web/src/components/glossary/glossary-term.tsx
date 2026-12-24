// SPDX-License-Identifier: AGPL-3.0-only
import { TermHint } from "@tego/ui";
import { getTranslations } from "next-intl/server";

/** Glossary entries with a term and a definition in `glossary.<key>`. */
export type GlossaryKey =
  | "netWorth"
  | "accruedInterest"
  | "exchangeRate"
  | "coupon"
  | "dayCount"
  | "businessDay"
  | "compounding"
  | "earlyRedemption"
  | "coverageCap"
  | "netting"
  | "xirr"
  | "twr";

/** A technical term with its plain-language definition from the message catalog. */
export async function GlossaryTerm({ termKey }: { readonly termKey: GlossaryKey }) {
  const t = await getTranslations("glossary");
  const term = t(`${termKey}.term`);
  return (
    <TermHint definition={t(`${termKey}.definition`)} label={t("showDefinition", { term })}>
      {term}
    </TermHint>
  );
}
