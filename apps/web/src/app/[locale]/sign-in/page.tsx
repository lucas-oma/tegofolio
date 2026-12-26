// SPDX-License-Identifier: AGPL-3.0-only
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";

import { LocaleSwitcher } from "../../../components/locale-switcher";
import { getServerEnv } from "../../../env";
import { SignInForm } from "../../../features/auth/components/sign-in-form";
import { GuideLink } from "../../../features/guide/components/guide-link";
import { Link } from "../../../i18n/navigation";

export default async function SignInPage() {
  await connection(); // the settings are read when the page is opened, not when the app is built
  const t = await getTranslations("calculator");
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-surface px-4 py-12">
      <SignInForm />
      {getServerEnv().PUBLIC_CALCULATOR === "off" ? null : (
        <Link
          href="/calculator"
          className="text-center text-sm font-medium text-brand-foreground underline-offset-4 hover:underline"
        >
          {t("open")}
        </Link>
      )}
      <div className="flex items-center gap-6">
        <GuideLink />
        <LocaleSwitcher />
      </div>
    </main>
  );
}
