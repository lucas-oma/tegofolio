// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { useTranslations } from "next-intl";

import { useRouter } from "../../../i18n/navigation";
import { authClient } from "../../../lib/auth-client";

/** Ends the session and returns to the sign-in page. */
export function SignOutButton() {
  const t = useTranslations("auth");
  const router = useRouter();

  async function handleClick(): Promise<void> {
    await authClient.signOut();
    router.replace("/sign-in");
    router.refresh();
  }

  return (
    <button type="button" onClick={() => void handleClick()}>
      {t("signOut")}
    </button>
  );
}
