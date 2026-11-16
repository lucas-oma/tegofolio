// SPDX-License-Identifier: AGPL-3.0-only
import { createMoney, parseCurrencyCode, type Money } from "@tego/core";
import {
  Button,
  calculateContrastRatio,
  Card,
  CATEGORY_COLORS,
  COLOR_TOKEN_NAMES,
  CONTRAST_PAIRS,
  DARK_THEME,
  Input,
  LIGHT_THEME,
  MINIMUM_CONTRAST_BY_USE,
  StatusPill,
  Tray,
} from "@tego/ui";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";

import { RangeSelectorDemo } from "../../../features/design/range-selector-demo";
import { PrivacyToggle } from "../../../features/privacy/privacy-toggle";
import { PrivateValue } from "../../../features/privacy/private-value";
import { ThemeToggle } from "../../../features/theme/theme-toggle";
import { formatMoney } from "../../../i18n/format-money";
import { FORMAT_LOCALE_BY_LOCALE } from "../../../i18n/routing";

function money(amount: string, code: string): Money {
  const currency = parseCurrencyCode(code);
  if (!currency.ok) throw new Error(code);
  return createMoney(amount, currency.value);
}

/** Development-only reference of every token, contrast pair and component (docs/design-system.md §12). */
export default async function DesignPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }
  const t = await getTranslations("design");
  const tStatus = await getTranslations("status");
  const formatLocale = FORMAT_LOCALE_BY_LOCALE[await getLocale()];
  const samples = [
    formatMoney(money("228300000", "PYG"), { locale: formatLocale }),
    formatMoney(money("668933.81", "USD"), { locale: formatLocale }),
    formatMoney(money("250000", "BRL"), { locale: formatLocale }),
    formatMoney(money("1234.5", "EUR"), { locale: formatLocale }),
  ].join("   ");
  const uncovered = formatMoney(money("71700000", "PYG"), { locale: formatLocale, isCompact: true });
  const heading = "font-serif text-insight font-medium";
  const overline = "text-overline font-medium tracking-[0.06em] text-subtle-foreground uppercase";

  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-12 px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-page-title font-bold">{t("title")}</h1>
          <p className="text-lead text-muted-foreground">{t("lead")}</p>
        </div>
        <div className="flex gap-1">
          <PrivacyToggle side="top" />
          <ThemeToggle />
        </div>
      </header>

      <section className="flex flex-col gap-4">
        <h2 className={heading}>{t("colors")}</h2>
        <Tray>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {COLOR_TOKEN_NAMES.map((name) => (
              <Card key={name} className="flex flex-col gap-2 p-3">
                <span
                  className="h-10 rounded-md ring-1 ring-border"
                  style={{ background: `var(--${name})` }}
                />
                <code className="font-mono text-meta">{name}</code>
                <span className="font-mono text-meta text-muted-foreground tabular-nums">
                  {t("hexPair", { light: LIGHT_THEME[name], dark: DARK_THEME[name] })}
                </span>
              </Card>
            ))}
          </div>
        </Tray>
        <h3 className={overline}>{t("categories")}</h3>
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
          {CATEGORY_COLORS.map((color, index) => (
            <span
              key={color}
              className="flex-1"
              style={{ background: color }}
              title={t("categoryName", { index: index + 1 })}
            />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className={heading}>{t("contrast")}</h2>
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className={`${overline} text-left`}>
                <th className="px-4 py-3">{t("pair")}</th>
                <th className="px-4 py-3 text-right">{t("minimum")}</th>
                <th className="px-4 py-3 text-right">{t("light")}</th>
                <th className="px-4 py-3 text-right">{t("dark")}</th>
              </tr>
            </thead>
            <tbody>
              {CONTRAST_PAIRS.map(({ foreground, background, use }) => {
                const minimum = MINIMUM_CONTRAST_BY_USE[use];
                const ratios = [LIGHT_THEME, DARK_THEME].map((theme) =>
                  calculateContrastRatio(theme[foreground], theme[background]),
                );
                return (
                  <tr key={`${foreground}-${background}`} className="border-t border-border">
                    <td className="px-4 py-2 font-mono text-meta">
                      {t("pairName", { foreground, background })}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{minimum}</td>
                    {ratios.map((ratio, index) => (
                      <td key={index} className="px-4 py-2 text-right tabular-nums">
                        <StatusPill tone={ratio >= minimum ? "covered" : "at-risk"}>
                          {ratio.toFixed(2)} {ratio >= minimum ? t("passes") : t("fails")}
                        </StatusPill>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className={heading}>{t("typography")}</h2>
        <Card className="flex flex-col gap-4">
          <p className="font-serif text-page-title font-bold">{t("pageTitle")}</p>
          <p className="font-serif text-insight font-medium">
            {t.rich("insight", {
              amount: uncovered,
              highlight: (chunks) => <span className="text-uncovered-foreground">{chunks}</span>,
              institution: t("sampleInstitution"),
            })}
          </p>
          <PrivateValue value={samples.split("   ")[0] ?? ""} className="text-balance tabular-nums" />
          <p>{t("body")}</p>
        </Card>
        <h3 className={overline}>{t("glyphs")}</h3>
        <Tray>
          {(
            [
              ["font-sans", t("fontSans")],
              ["font-serif", t("fontSerif")],
              ["font-mono", t("fontMono")],
            ] as const
          ).map(([fontClass, label]) => (
            <Card key={fontClass} className="mb-2 flex flex-col gap-1 last:mb-0">
              <span className="text-meta text-muted-foreground">{label}</span>
              <span className={`${fontClass} text-2xl tabular-nums`}>{samples}</span>
            </Card>
          ))}
        </Tray>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className={heading}>{t("components")}</h2>
        <Tray>
          <Card className="flex flex-col gap-6">
            <div className="flex flex-wrap gap-3">
              <Button>{t("buttons.primary")}</Button>
              <Button variant="secondary">{t("buttons.secondary")}</Button>
              <Button variant="outline">{t("buttons.outline")}</Button>
              <Button variant="ghost">{t("buttons.ghost")}</Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <StatusPill tone="covered">{tStatus("covered")}</StatusPill>
              <StatusPill tone="uncovered">{tStatus("uncovered")}</StatusPill>
              <StatusPill tone="at-risk">{tStatus("atRisk")}</StatusPill>
              <StatusPill tone="gain">{tStatus("upToDate")}</StatusPill>
              <StatusPill tone="loss">{tStatus("missedCoupon")}</StatusPill>
            </div>
            <RangeSelectorDemo />
            <Input placeholder={t("inputPlaceholder")} className="max-w-sm" />
          </Card>
        </Tray>
      </section>
    </main>
  );
}
