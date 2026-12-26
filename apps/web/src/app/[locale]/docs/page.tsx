// SPDX-License-Identifier: AGPL-3.0-only
import { type Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { GuidePage } from "../../../features/guide/components/guide-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("guide");
  return { title: `${t("title")} · Tego`, description: t("metaDescription") };
}

export default function GuideIntroductionPage() {
  return <GuidePage slug={undefined} />;
}
