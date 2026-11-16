// SPDX-License-Identifier: AGPL-3.0-only
import { cva, type VariantProps } from "class-variance-authority";
import { type HTMLAttributes } from "react";

import { cn } from "./cn";

const statusPillVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-meta font-medium",
  {
    variants: {
      tone: {
        covered: "bg-covered-soft text-covered-foreground",
        uncovered: "bg-uncovered-soft text-uncovered-foreground",
        "at-risk": "bg-at-risk-soft text-at-risk-foreground",
        gain: "bg-gain-soft text-gain-foreground",
        loss: "bg-loss-soft text-loss-foreground",
        neutral: "bg-muted text-muted-foreground",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

const dotClassByTone = {
  covered: "bg-covered",
  uncovered: "bg-uncovered",
  "at-risk": "bg-at-risk",
  gain: "bg-gain",
  loss: "bg-loss",
  neutral: "bg-neutral-data",
} as const;

export type StatusPillProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof statusPillVariants>;

/**
 * Small status label on a soft tinted background, with a dot. The label text carries the meaning; color
 * is never the only signal (§2.3).
 */
export function StatusPill({ className, tone, children, ...props }: StatusPillProps) {
  return (
    <span className={cn(statusPillVariants({ tone }), className)} {...props}>
      <span aria-hidden className={cn("size-1.5 rounded-full", dotClassByTone[tone ?? "neutral"])} />
      {children}
    </span>
  );
}
