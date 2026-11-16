// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { useTranslations } from "next-intl";

import { usePrivacy } from "./privacy-provider";

type PrivateValueProps = {
  /** The already-formatted amount (formatting happens on the server). */
  readonly value: string;
  readonly className?: string;
};

const MASK = "••••••";

/**
 * Shows an amount, or a fixed-width mask in privacy mode. Screen readers hear "hidden amount" instead of
 * the number (§6).
 */
export function PrivateValue({ value, className }: PrivateValueProps) {
  const t = useTranslations("shell.privacy");
  const { isPrivate } = usePrivacy();
  return isPrivate ? (
    <span className={className} aria-label={t("hidden")} role="img">
      {MASK}
    </span>
  ) : (
    <span className={className}>{value}</span>
  );
}
