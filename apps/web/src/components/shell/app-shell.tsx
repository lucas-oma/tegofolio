// SPDX-License-Identifier: AGPL-3.0-only
import { Tooltip } from "@tego/ui";
import { Bell, CalendarDays, FileSpreadsheet, House, ShieldCheck } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";

import { SignOutButton } from "../../features/auth/components/sign-out-button";
import { ExampleNotice } from "../../features/example-household/components/example-notice";
import { GuideLink } from "../../features/guide/components/guide-link";
import { HouseholdNotice } from "../../features/households/components/household-notice";
import { PrivacyToggle } from "../../features/privacy/privacy-toggle";
import { ThemeToggle } from "../../features/theme/theme-toggle";
import { Link } from "../../i18n/navigation";
import { LocaleSwitcher } from "../locale-switcher";
import { TegoMark } from "./tego-mark";

/**
 * Signed-in layout (§4): a slim icon rail on desktop, a floating pill tab bar on mobile, and centered
 * content up to ~1200px. Privacy, theme and sign-out stay one click away.
 */
export async function AppShell({ children }: { readonly children: ReactNode }) {
  const t = await getTranslations("shell");

  return (
    <div className="min-h-dvh">
      <nav
        aria-label={t("navigation")}
        className="fixed inset-y-0 left-0 hidden w-16 flex-col items-center gap-2 border-r border-border bg-background py-4 md:flex"
      >
        <TegoMark />
        <div className="mt-6 flex flex-col gap-1">
          <Tooltip content={t("home")} side="right">
            <Link
              href="/"
              aria-label={t("home")}
              className="flex size-11 items-center justify-center rounded-full text-foreground hover:bg-accent"
            >
              <House strokeWidth={1.5} className="size-5" />
            </Link>
          </Tooltip>
          <Tooltip content={t("coverage")} side="right">
            <Link
              href="/coverage"
              aria-label={t("coverage")}
              className="flex size-11 items-center justify-center rounded-full text-foreground hover:bg-accent"
            >
              <ShieldCheck strokeWidth={1.5} className="size-5" />
            </Link>
          </Tooltip>
          <Tooltip content={t("alerts")} side="right">
            <Link
              href="/alerts"
              aria-label={t("alerts")}
              className="flex size-11 items-center justify-center rounded-full text-foreground hover:bg-accent"
            >
              <Bell strokeWidth={1.5} className="size-5" />
            </Link>
          </Tooltip>
          <Tooltip content={t("calendar")} side="right">
            <Link
              href="/calendar"
              aria-label={t("calendar")}
              className="flex size-11 items-center justify-center rounded-full text-foreground hover:bg-accent"
            >
              <CalendarDays strokeWidth={1.5} className="size-5" />
            </Link>
          </Tooltip>
          <Tooltip content={t("data")} side="right">
            <Link
              href="/data"
              aria-label={t("data")}
              className="flex size-11 items-center justify-center rounded-full text-foreground hover:bg-accent"
            >
              <FileSpreadsheet strokeWidth={1.5} className="size-5" />
            </Link>
          </Tooltip>
        </div>
        <div className="mt-auto flex flex-col gap-1">
          <PrivacyToggle />
          <ThemeToggle />
          <SignOutButton />
        </div>
      </nav>

      <main className="mx-auto max-w-[1200px] px-4 pt-8 pb-28 sm:px-6 md:pb-12 md:pl-24">
        <ExampleNotice />
        <HouseholdNotice />
        {children}
        <footer className="mt-16 flex items-center justify-between gap-4 border-t border-border pt-6">
          <GuideLink />
          <LocaleSwitcher />
        </footer>
      </main>

      <nav
        aria-label={t("navigation")}
        className="fixed inset-x-4 bottom-4 flex items-center justify-around rounded-full bg-card/80 px-2 py-1.5 shadow-card backdrop-blur md:hidden"
      >
        <Link
          href="/"
          aria-label={t("home")}
          className="flex size-11 items-center justify-center rounded-full text-foreground"
        >
          <House strokeWidth={1.5} className="size-5" />
        </Link>
        <Link
          href="/coverage"
          aria-label={t("coverage")}
          className="flex size-11 items-center justify-center rounded-full text-foreground"
        >
          <ShieldCheck strokeWidth={1.5} className="size-5" />
        </Link>
        <Link
          href="/alerts"
          aria-label={t("alerts")}
          className="flex size-11 items-center justify-center rounded-full text-foreground"
        >
          <Bell strokeWidth={1.5} className="size-5" />
        </Link>
        <Link
          href="/calendar"
          aria-label={t("calendar")}
          className="flex size-11 items-center justify-center rounded-full text-foreground"
        >
          <CalendarDays strokeWidth={1.5} className="size-5" />
        </Link>
        <Link
          href="/data"
          aria-label={t("data")}
          className="flex size-11 items-center justify-center rounded-full text-foreground"
        >
          <FileSpreadsheet strokeWidth={1.5} className="size-5" />
        </Link>
        <PrivacyToggle side="top" />
        <SignOutButton side="top" />
      </nav>
    </div>
  );
}
