// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { usePrivacy } from "../../privacy/privacy-provider";

export type RetirementChartPoint = {
  readonly year: string;
  /** For drawing only: amounts shown as text come from `cases`. */
  readonly range: readonly [number, number];
  readonly middle: number;
  /** The good, middle and bad cases, with their names. */
  readonly cases: readonly { readonly label: string; readonly formatted: string }[];
};

type RetirementChartProps = {
  readonly points: readonly RetirementChartPoint[];
  /** Accessible summary (the table below the chart has every value). */
  readonly label: string;
  readonly hiddenAmount: string;
  /** Marks when they stop working, if it's ahead. */
  readonly retirement: { readonly year: string; readonly label: string } | undefined;
};

/** The middle case as a line, inside a band from the bad to the good one (§7). */
export function RetirementChart({ points, label, hiddenAmount, retirement }: RetirementChartProps) {
  const { isPrivate } = usePrivacy();
  return (
    <div role="img" aria-label={label} className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={[...points]} margin={{ top: 24, right: 12, bottom: 0, left: 12 }}>
          <XAxis
            dataKey="year"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            interval="preserveStartEnd"
            minTickGap={32}
          />
          <YAxis hide domain={[(low: number) => Math.min(0, low), (high: number) => Math.max(0, high)]} />
          <ReferenceLine y={0} stroke="var(--border)" />
          <Tooltip
            cursor={{ stroke: "var(--border)" }}
            content={({ active, label: hovered }) => {
              const point = points.find(({ year }) => year === hovered);
              if (!active || point === undefined) return null;
              return (
                <div className="rounded-lg bg-card px-3 py-2 text-sm shadow-card">
                  <div className="text-meta text-muted-foreground">{point.year}</div>
                  {point.cases.map((entry) => (
                    <div key={entry.label} className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{entry.label}</span>
                      <span className="font-semibold tabular-nums">
                        {isPrivate ? hiddenAmount : entry.formatted}
                      </span>
                    </div>
                  ))}
                </div>
              );
            }}
          />
          <Area
            dataKey="range"
            type="monotone"
            stroke="none"
            fill="var(--foreground)"
            fillOpacity={0.12}
            isAnimationActive={false}
            activeDot={false}
          />
          <Line
            dataKey="middle"
            type="monotone"
            stroke="var(--foreground)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
            activeDot={{ r: 5, fill: "var(--foreground)", stroke: "var(--card)", strokeWidth: 2 }}
          />
          {retirement === undefined ? null : (
            <ReferenceLine
              x={retirement.year}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              label={{
                value: retirement.label,
                position: "top",
                fill: "var(--muted-foreground)",
                fontSize: 12,
              }}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
