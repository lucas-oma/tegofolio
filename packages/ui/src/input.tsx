// SPDX-License-Identifier: AGPL-3.0-only
import { type InputHTMLAttributes } from "react";

import { cn } from "./cn";

/** 40px input on the warm sand tint, no heavy border, brass focus ring. */
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-10 w-full rounded-md bg-input px-3 text-base text-foreground placeholder:text-muted-foreground disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
