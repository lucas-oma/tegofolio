// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { SegmentedControl, type SegmentedControlOption } from "@tego/ui";
import { useTransition } from "react";

import { useRouter } from "../i18n/navigation";

type AddressSelectorProps = {
  /** Labels are translated by the caller. */
  readonly options: readonly SegmentedControlOption[];
  readonly value: string;
  readonly label: string;
  /** The address each choice opens is `path?parameter=value`. */
  readonly path: string;
  readonly parameter: string;
  /** The page's other options, which stay as they are. */
  readonly keep?: Readonly<Record<string, string>>;
};

/** Chooses what a page shows. The choice is in the address, so it can be opened again. */
export function AddressSelector({ options, value, label, path, parameter, keep }: AddressSelectorProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <SegmentedControl
      options={options}
      value={value}
      onValueChange={(next) => {
        startTransition(() => {
          router.replace(`${path}?${new URLSearchParams({ ...keep, [parameter]: next }).toString()}`, {
            scroll: false,
          });
        });
      }}
      label={label}
      className={`max-w-full self-start overflow-x-auto ${isPending ? "opacity-60" : ""}`}
    />
  );
}
