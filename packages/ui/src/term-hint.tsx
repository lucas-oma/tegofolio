// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Tooltip as TooltipPrimitive } from "radix-ui";
import { useState, type ReactNode } from "react";

import { cn } from "./cn";

export type TermHintProps = {
  /** The term as shown in the sentence (already translated). */
  readonly children: ReactNode;
  /** Plain-language definition (already translated). */
  readonly definition: string;
  /** Accessible name of the trigger, e.g. "Ver qué significa XIRR". */
  readonly label: string;
  readonly className?: string;
};

/**
 * A technical term that explains itself (docs/design-system.md §10): dotted underline, definition on
 * hover, on keyboard focus, and on tap (touch screens have no hover).
 */
export function TermHint({ children, definition, label, className }: TermHintProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <TooltipPrimitive.Root open={isOpen} onOpenChange={setIsOpen} delayDuration={150}>
      <TooltipPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={() => {
            setIsOpen((current) => !current);
          }}
          className={cn(
            "cursor-help underline decoration-subtle-foreground decoration-dotted underline-offset-4",
            className,
          )}
        >
          {children}
        </button>
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side="top"
          sideOffset={8}
          className="z-50 max-w-xs rounded-md bg-card px-3 py-2 text-meta text-foreground shadow-card"
        >
          {definition}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
