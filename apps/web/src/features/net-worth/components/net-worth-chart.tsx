// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { useId } from "react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { usePrivacy } from "../../privacy/privacy-provider";

/** Net worth at the end of a day. */
export type NetWorthChartPoint = {
  /** Unique, unlike the month's label. */
  readonly date: string;
  /** Short label for the axis (e.g. "mar. 27"). */
  readonly label: string;
  readonly fullDate: string;
  /** For drawing only: amounts shown as text come from `formatted`. `null` leaves a gap in the line. */
  readonly height: number | null;
  readonly formatted: string;
  /** What's missing or approximate that day, if anything. */
  readonly note: string | undefined;
  /** Something else worth showing about a normal point. */
  readonly detail?: string | undefined;
};

type NetWorthChartProps = {
  readonly points: readonly NetWorthChartPoint[];
  /** Accessible summary (the table below the chart has every value). */
  readonly label: string;
  readonly hiddenAmount: string;
};

/**
 * Net worth over time (§7): one line from zero. A hollow point has something missing, and a day that can't be
 * worked out is a gap. In privacy mode the line keeps its shape and amounts are hidden.
 */
export function NetWorthChart({ points, label, hiddenAmount }: NetWorthChartProps) {
  const { isPrivate } = usePrivacy();
  const gradientId = useId();
  const labelByDate = new Map(points.map((point) => [point.date, point.label]));
  return (
    <div role="img" aria-label={label} className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={[...points]} margin={{ top: 12, right: 12, bottom: 0, left: 12 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--foreground)" stopOpacity={0.2} />
              <stop offset="100%" stopColor="var(--foreground)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="date"
            tickFormatter={(date) => labelByDate.get(String(date)) ?? ""}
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
              const point = points.find(({ date }) => date === hovered);
              if (!active || point === undefined) return null;
              return (
                <div className="max-w-64 rounded-lg bg-card px-3 py-2 text-sm shadow-card">
                  <div className="text-meta text-muted-foreground">{point.fullDate}</div>
                  <div className="font-semibold tabular-nums">
                    {isPrivate ? hiddenAmount : point.formatted}
                  </div>
                  {[point.note, point.detail].map((text) =>
                    text === undefined ? null : (
                      <div key={text} className="text-meta text-muted-foreground">
                        {text}
                      </div>
                    ),
                  )}
                </div>
              );
            }}
          />
          <Area
            dataKey="height"
            type="monotone"
            stroke="var(--foreground)"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            isAnimationActive={false}
            dot={({ cx, cy, index }: { cx?: number; cy?: number; index?: number }) => {
              const point = index === undefined ? undefined : points[index];
              const key = point?.date ?? String(index);
              if (point === undefined || point.height === null || cx === undefined || cy === undefined) {
                return <g key={key} />;
              }
              // A point between two gaps has no line that shows it.
              const isAlone =
                (points[(index ?? 0) - 1]?.height ?? null) === null &&
                (points[(index ?? 0) + 1]?.height ?? null) === null;
              if (point.note === undefined && !isAlone) return <g key={key} />;
              return (
                <circle
                  key={key}
                  cx={cx}
                  cy={cy}
                  r={4}
                  stroke="var(--foreground)"
                  strokeWidth={2}
                  fill={point.note === undefined ? "var(--foreground)" : "var(--card)"}
                />
              );
            }}
            activeDot={{ r: 5, fill: "var(--foreground)", stroke: "var(--card)", strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
