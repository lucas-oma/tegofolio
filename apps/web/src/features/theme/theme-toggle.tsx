// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Tooltip } from "@tego/ui";
import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";

/** Switches between light and dark. The icon shows the theme you'll switch to. */
export function ThemeToggle() {
  const t = useTranslations("shell.theme");
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const label = isDark ? t("toLight") : t("toDark");

  return (
    <Tooltip content={label} side="right">
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        onClick={() => {
          setTheme(isDark ? "light" : "dark");
        }}
      >
        {isDark ? <Sun strokeWidth={1.5} /> : <Moon strokeWidth={1.5} />}
      </Button>
    </Tooltip>
  );
}
