// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Tooltip as TooltipPrimitive } from "radix-ui";
import { type ReactNode } from "react";

export type TooltipProps = {
  /** Already-translated tooltip text. */
  readonly content: ReactNode;
  readonly children: ReactNode;
  readonly side?: "top" | "right" | "bottom" | "left";
};

/** Small card shown on hover and keyboard focus. Wrap the app once in `TooltipProvider`. */
export function Tooltip({ content, children, side = "top" }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          className="z-50 rounded-md bg-card px-2.5 py-1.5 text-meta text-foreground shadow-card"
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/** Shares tooltip timing across the app. */
export const TooltipProvider = TooltipPrimitive.Provider;
