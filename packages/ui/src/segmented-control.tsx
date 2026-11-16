// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { ToggleGroup } from "radix-ui";

import { cn } from "./cn";

export type SegmentedControlOption = { readonly value: string; readonly label: string };

export type SegmentedControlProps = {
  readonly options: readonly SegmentedControlOption[];
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  /** Accessible name of the whole control (translated by the caller). */
  readonly label: string;
  readonly className?: string;
};

/** Pill track with one selected option (time ranges, view switches). Arrow keys move between options. */
export function SegmentedControl({ options, value, onValueChange, label, className }: SegmentedControlProps) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next !== "") onValueChange(next);
      }}
      aria-label={label}
      className={cn("inline-flex rounded-full bg-muted p-1", className)}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className="min-h-9 rounded-full px-3 text-sm text-muted-foreground transition-colors duration-150 data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-foreground data-[state=on]:shadow-card"
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
