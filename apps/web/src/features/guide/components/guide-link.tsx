// SPDX-License-Identifier: AGPL-3.0-only
import { CircleHelp } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { Link } from "../../../i18n/navigation";
import { type GuideTopicSlug } from "../guide-types";

/** A link to the guide, or straight to the topic that explains the current page. */
export async function GuideLink({ topic }: { readonly topic?: GuideTopicSlug }) {
  const t = await getTranslations("guide");
  return (
    <Link
      href={topic === undefined ? "/docs" : `/docs/${topic}`}
      className="inline-flex min-h-9 items-center gap-1.5 self-start text-sm font-medium text-brand-foreground underline-offset-4 hover:underline"
    >
      <CircleHelp strokeWidth={1.5} aria-hidden className="size-4" />
      {t(topic === undefined ? "title" : "howItWorks")}
    </Link>
  );
}
