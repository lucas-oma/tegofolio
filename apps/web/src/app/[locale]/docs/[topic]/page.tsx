// SPDX-License-Identifier: AGPL-3.0-only
import { type Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { GuidePage } from "../../../../features/guide/components/guide-page";
import { GUIDE_BY_LOCALE } from "../../../../features/guide/guide-content.generated";
import { GUIDE_TOPICS } from "../../../../features/guide/guide-types";

type GuideTopicPageProps = { readonly params: Promise<{ readonly topic: string }> };

export function generateStaticParams(): { topic: string }[] {
  return GUIDE_TOPICS.map((topic) => ({ topic }));
}

const findSlug = async ({ params }: GuideTopicPageProps) => {
  const { topic } = await params;
  return GUIDE_TOPICS.find((slug) => slug === topic);
};

export async function generateMetadata(props: GuideTopicPageProps): Promise<Metadata> {
  const slug = await findSlug(props);
  const t = await getTranslations("guide");
  const topic = GUIDE_BY_LOCALE[await getLocale()].topics.find((candidate) => candidate.slug === slug);
  return { title: `${topic?.title ?? t("title")} · Tego`, description: t("metaDescription") };
}

export default async function GuideTopicPage(props: GuideTopicPageProps) {
  const slug = await findSlug(props);
  if (slug === undefined) notFound();
  return <GuidePage slug={slug} />;
}
