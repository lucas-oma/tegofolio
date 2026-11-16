// SPDX-License-Identifier: AGPL-3.0-only
import { type HTMLAttributes } from "react";

import { cn } from "./cn";

/** Large section container behind cards (the "tray"). No shadow; rounded 24px. */
export function Tray({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-2xl bg-surface p-2 sm:p-3", className)} {...props} />;
}

/** White card with a hairline ring and soft shadow; rows stack inside a tray with 8px gaps. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-lg bg-card p-4 shadow-card sm:p-5", className)} {...props} />;
}
