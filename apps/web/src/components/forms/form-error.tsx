// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { cn } from "@tego/ui";
import { useTranslations } from "next-intl";

import { type ActionResult } from "../../server/action-result";

/** Why a form wasn't saved, in the user's language. */
export function FormError({
  state,
  className,
}: {
  readonly state: ActionResult | null;
  readonly className?: string;
}) {
  const t = useTranslations("errors");
  if (state?.ok !== false) return null;
  return (
    <p
      role="alert"
      className={cn("rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground", className)}
    >
      {t(state.code)}
    </p>
  );
}
