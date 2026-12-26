// SPDX-License-Identifier: AGPL-3.0-only
/** Parts with a color of their own; the smaller ones after them share the neutral one. */
const COLORED_PARTS = 8;

/** The color of the part at a position, largest first. */
export function getPartColor(index: number): string {
  return index < COLORED_PARTS ? `var(--category-${String(index + 1)})` : "var(--neutral-data)";
}

/** One thin bar split by share (§6). The table next to it has every part's name and amount. */
export function BreakdownBar({
  shares,
  label,
}: {
  readonly shares: readonly number[];
  readonly label: string;
}) {
  return (
    <div role="img" aria-label={label} className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
      {shares.map((share, index) => (
        <span
          // Parts have no identity here besides their place.
          key={index}
          className="h-full min-w-0.5"
          style={{ flexGrow: share, flexBasis: 0, backgroundColor: getPartColor(index) }}
        />
      ))}
    </div>
  );
}
