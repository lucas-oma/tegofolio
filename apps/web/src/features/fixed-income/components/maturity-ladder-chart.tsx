// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { usePrivacy } from "../../privacy/privacy-provider";

/** One bar: a month and the principal maturing in it, in one currency. */
export type LadderBar = {
  readonly month: string;
  /** Short month label for the axis (e.g. "mar. 27"). */
  readonly label: string;
  /**
   * Bar height. A number is used for drawing only; every amount shown as text comes from `formatted`,
   * which was computed from exact decimals.
   */
  readonly height: number;
  readonly formatted: string;
};

type MaturityLadderChartProps = {
  readonly bars: readonly LadderBar[];
  /** Accessible summary (the table below the chart has every value). */
  readonly label: string;
  readonly hiddenAmount: string;
  /** CSS color, a design token (e.g. `var(--category-1)`). */
  readonly color: string;
};

/**
 * Principal maturing per month, in one currency (§7): minimal chrome, rounded bars, a small tooltip. In
 * privacy mode the bars keep their shape and amounts are hidden.
 */
export function MaturityLadderChart({ bars, label, hiddenAmount, color }: MaturityLadderChartProps) {
  const { isPrivate } = usePrivacy();
  return (
    <div role="img" aria-label={label} className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={[...bars]} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            interval="preserveStartEnd"
          />
          <Tooltip
            cursor={{ fill: "var(--accent)" }}
            content={({ active, label: hovered }) => {
              const bar = bars.find((candidate) => candidate.label === hovered);
              if (!active || bar === undefined) return null;
              return (
                <div className="rounded-lg bg-card px-3 py-2 text-sm shadow-card">
                  <div className="text-meta text-muted-foreground">{bar.label}</div>
                  <div className="font-semibold tabular-nums">{isPrivate ? hiddenAmount : bar.formatted}</div>
                </div>
              );
            }}
          />
          <Bar
            dataKey="height"
            fill={color}
            radius={[4, 4, 0, 0]}
            maxBarSize={48}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
