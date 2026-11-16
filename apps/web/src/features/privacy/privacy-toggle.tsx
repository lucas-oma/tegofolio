// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Tooltip } from "@tego/ui";
import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";

import { usePrivacy } from "./privacy-provider";

/** One click to hide or show every amount (§1: privacy is visible). */
export function PrivacyToggle({ side = "right" }: { readonly side?: "right" | "top" }) {
  const t = useTranslations("shell.privacy");
  const { isPrivate, togglePrivacy } = usePrivacy();
  const label = isPrivate ? t("show") : t("hide");

  return (
    <Tooltip content={label} side={side}>
      <Button variant="ghost" size="icon" aria-label={label} aria-pressed={isPrivate} onClick={togglePrivacy}>
        {isPrivate ? <EyeOff strokeWidth={1.5} /> : <Eye strokeWidth={1.5} />}
      </Button>
    </Tooltip>
  );
}
