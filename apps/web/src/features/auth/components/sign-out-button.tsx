// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Tooltip } from "@tego/ui";
import { LogOut } from "lucide-react";
import { useTranslations } from "next-intl";

import { useRouter } from "../../../i18n/navigation";
import { authClient } from "../../../lib/auth-client";

/** Ends the session and returns to the sign-in page. */
export function SignOutButton({ side = "right" }: { readonly side?: "right" | "top" }) {
  const t = useTranslations("auth");
  const router = useRouter();

  async function handleClick(): Promise<void> {
    await authClient.signOut();
    router.replace("/sign-in");
    router.refresh();
  }

  return (
    <Tooltip content={t("signOut")} side={side}>
      <Button variant="ghost" size="icon" aria-label={t("signOut")} onClick={() => void handleClick()}>
        <LogOut strokeWidth={1.5} />
      </Button>
    </Tooltip>
  );
}
