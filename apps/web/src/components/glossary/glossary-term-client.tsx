// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { TermHint } from "@tego/ui";
import { useTranslations } from "next-intl";

import { type GlossaryKey } from "./glossary-term";

/** {@link GlossaryTerm} for client components (forms), reading the same `glossary.<key>` messages. */
export function GlossaryTermClient({ termKey }: { readonly termKey: GlossaryKey }) {
  const t = useTranslations("glossary");
  const term = t(`${termKey}.term`);
  return (
    <TermHint definition={t(`${termKey}.definition`)} label={t("showDefinition", { term })}>
      {term}
    </TermHint>
  );
}
