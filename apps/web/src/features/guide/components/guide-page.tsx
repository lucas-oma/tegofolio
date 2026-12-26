// SPDX-License-Identifier: AGPL-3.0-only
import { getLocale, getTranslations } from "next-intl/server";
import { type ReactNode } from "react";

import { LocaleSwitcher } from "../../../components/locale-switcher";
import { TegoMark } from "../../../components/shell/tego-mark";
import { Link } from "../../../i18n/navigation";
import { GUIDE_BY_LOCALE } from "../guide-content.generated";
import { type GuideTopicSlug } from "../guide-types";
import { GuideBlocks } from "./guide-blocks";

/** A page of the guide: the introduction, or one topic. Readable without signing in (ADR-0036). */
export async function GuidePage({ slug }: { readonly slug: GuideTopicSlug | undefined }) {
  const t = await getTranslations("guide");
  const guide = GUIDE_BY_LOCALE[await getLocale()];
  const pages = [
    { slug: undefined, href: "/docs", title: t("introduction"), blocks: guide.introduction },
    ...guide.topics.map((topic) => ({ ...topic, href: `/docs/${topic.slug}` })),
  ];
  const index = pages.findIndex((page) => page.slug === slug);
  const page = pages[index];
  if (page === undefined) return null;
  const previous = pages[index - 1];
  const next = pages[index + 1];
  const subheadings = page.blocks.flatMap((block) => (block.type === "subheading" ? [block] : []));

  const menu: ReactNode = (
    <ul className="flex flex-col gap-1">
      {pages.map(({ href, title }) => (
        <li key={href}>
          <Link
            href={href}
            aria-current={href === page.href ? "page" : undefined}
            className="flex min-h-10 items-center rounded-md px-3 text-sm hover:bg-accent aria-[current=page]:bg-muted aria-[current=page]:font-semibold"
          >
            {title}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6 md:py-10">
      <header className="flex items-center justify-between gap-4">
        <Link href="/docs" className="flex items-center gap-3 font-semibold">
          <TegoMark />
          {t("title")}
        </Link>
        <Link
          href="/"
          className="text-sm font-medium text-brand-foreground underline-offset-4 hover:underline"
        >
          {t("openApp")}
        </Link>
      </header>
      <div className="mt-6 gap-10 md:mt-10 md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
        <details className="mb-6 rounded-lg bg-card p-4 shadow-card md:hidden">
          <summary className="cursor-pointer text-sm font-semibold">
            {t("currentTopic", { title: page.title })}
          </summary>
          <nav aria-label={t("topics")} className="mt-3">
            {menu}
          </nav>
        </details>
        <nav aria-label={t("topics")} className="sticky top-6 hidden self-start md:block">
          {menu}
        </nav>
        <main className="flex max-w-[44rem] flex-col gap-4 leading-relaxed">
          <h1 className="font-serif text-page-title leading-tight font-bold">
            {slug === undefined ? guide.title : page.title}
          </h1>
          {subheadings.length === 0 ? null : (
            <nav aria-label={t("onThisPage")} className="rounded-lg bg-surface p-4 text-sm">
              <p className="font-semibold">{t("onThisPage")}</p>
              <ul className="mt-2 flex flex-col gap-1">
                {subheadings.map(({ id, text }) => (
                  <li key={id}>
                    <a href={`#${id}`} className="text-brand-foreground underline-offset-4 hover:underline">
                      {text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <GuideBlocks blocks={page.blocks} />
          <div className="mt-8 flex flex-wrap justify-between gap-4 border-t border-border pt-6 text-sm">
            {previous === undefined ? null : (
              <Link href={previous.href} rel="prev" className="flex flex-col hover:underline">
                <span className="text-meta text-muted-foreground">{t("previous")}</span>
                <span className="font-medium text-brand-foreground">{previous.title}</span>
              </Link>
            )}
            {next === undefined ? null : (
              <Link href={next.href} rel="next" className="ml-auto flex flex-col text-right hover:underline">
                <span className="text-meta text-muted-foreground">{t("next")}</span>
                <span className="font-medium text-brand-foreground">{next.title}</span>
              </Link>
            )}
          </div>
          <footer className="mt-6 flex justify-end">
            <LocaleSwitcher />
          </footer>
        </main>
      </div>
    </div>
  );
}
