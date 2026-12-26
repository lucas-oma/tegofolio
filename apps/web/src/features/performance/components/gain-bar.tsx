// SPDX-License-Identifier: AGPL-3.0-only

/** A thin bar from the middle: right for a gain, left for a loss. The amount next to it says how much. */
export function GainBar({ fraction }: { /** Of the largest one: −1 to 1. */ readonly fraction: number }) {
  const isLoss = fraction < 0;
  return (
    <span aria-hidden="true" className="relative block h-2 w-full">
      <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
      <span
        className={`absolute inset-y-0 ${isLoss ? "right-1/2 rounded-l-full bg-loss" : "left-1/2 rounded-r-full bg-gain"}`}
        style={{ width: `${String(Math.abs(fraction) * 50)}%` }}
      />
    </span>
  );
}
