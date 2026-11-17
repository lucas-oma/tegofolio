// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ChangeEvent } from "react";

import { usePathname, useRouter } from "../i18n/navigation";
import { routing } from "../i18n/routing";

/** Lets the user switch the UI language; it lists every locale that has a message catalog. */
export function LocaleSwitcher() {
  const t = useTranslations("localeSwitcher");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  function handleChange(event: ChangeEvent<HTMLSelectElement>): void {
    const nextLocale = routing.locales.find((candidate) => candidate === event.target.value);
    if (nextLocale !== undefined) {
      router.replace(pathname, { locale: nextLocale });
    }
  }

  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      <Languages strokeWidth={1.5} aria-hidden="true" className="size-4" />
      <span className="sr-only">{t("label")}</span>
      <select
        value={locale}
        onChange={handleChange}
        className="h-9 rounded-full bg-muted px-3 text-sm text-foreground"
      >
        {routing.locales.map((option) => (
          <option key={option} value={option}>
            {t("localeName", { locale: option })}
          </option>
        ))}
      </select>
    </label>
  );
}
