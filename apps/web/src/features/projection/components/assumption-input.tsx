// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Input } from "@tego/ui";
import { useId } from "react";

type AssumptionInputProps = {
  readonly label: string;
  readonly hints: readonly string[];
  readonly value: string;
  readonly error: string | undefined;
  readonly onChange: (value: string) => void;
};

/** Something the person assumes, as typed. */
export function AssumptionInput({ label, hints, value, error, onChange }: AssumptionInputProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input
        id={id}
        value={value}
        autoComplete="off"
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <div id={`${id}-hint`} className="flex flex-col gap-1 text-meta text-muted-foreground">
        {error === undefined ? null : <p className="text-loss-foreground">{error}</p>}
        {hints.map((hint) => (
          <p key={hint}>{hint}</p>
        ))}
      </div>
    </div>
  );
}
