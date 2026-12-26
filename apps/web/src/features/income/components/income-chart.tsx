// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { usePrivacy } from "../../privacy/privacy-provider";

/** One month's income. Numbers are for drawing only; amounts shown as text come from the formatted ones. */
export type IncomeBar = {
  readonly month: string;
  /** Short label for the axis (e.g. "mar. 27"). */
  readonly label: string;
  readonly received: number;
  readonly expected: number;
  readonly formattedReceived: string;
  readonly formattedExpected: string;
};

type IncomeChartProps = {
  readonly bars: readonly IncomeBar[];
  /** Accessible summary (the table below the chart has every value). */
  readonly label: string;
  readonly receivedLabel: string;
  readonly expectedLabel: string;
  readonly hiddenAmount: string;
};

const COLOR = "var(--category-1)";
const RECEIVED_SWATCH = "bg-(--category-1)";
const EXPECTED_SWATCH = "border-2 border-(--category-1)";

/**
 * Income per month in one currency (§7): solid bars for what was received and outlined ones for what's
 * expected, so they differ without color. In privacy mode the bars keep their shape and amounts are hidden.
 */
export function IncomeChart({ bars, label, receivedLabel, expectedLabel, hiddenAmount }: IncomeChartProps) {
  const { isPrivate } = usePrivacy();
  const labelByMonth = new Map(bars.map((bar) => [bar.month, bar.label]));
  const row = (name: string, swatch: string, formatted: string) => (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className={`size-2.5 rounded-[3px] ${swatch}`} />
      <span className="text-muted-foreground">{name}</span>
      <span className="ml-auto pl-4 font-semibold tabular-nums">{isPrivate ? hiddenAmount : formatted}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-4 text-meta text-muted-foreground">
        {[
          [receivedLabel, RECEIVED_SWATCH],
          [expectedLabel, EXPECTED_SWATCH],
        ].map(([name, swatch]) => (
          <li key={name} className="flex items-center gap-2">
            <span aria-hidden="true" className={`size-2.5 rounded-[3px] ${swatch ?? ""}`} />
            {name}
          </li>
        ))}
      </ul>
      <div role="img" aria-label={label} className="h-48 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={[...bars]} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <XAxis
              dataKey="month"
              tickFormatter={(month) => labelByMonth.get(String(month)) ?? ""}
              axisLine={false}
              tickLine={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <Tooltip
              cursor={{ fill: "var(--accent)" }}
              content={({ active, label: hovered }) => {
                const bar = bars.find(({ month }) => month === hovered);
                if (!active || bar === undefined) return null;
                return (
                  <div className="flex flex-col gap-1 rounded-lg bg-card px-3 py-2 text-sm shadow-card">
                    <div className="text-meta text-muted-foreground">{bar.label}</div>
                    {bar.received === 0 && bar.expected > 0
                      ? null
                      : row(receivedLabel, RECEIVED_SWATCH, bar.formattedReceived)}
                    {bar.expected === 0 ? null : row(expectedLabel, EXPECTED_SWATCH, bar.formattedExpected)}
                  </div>
                );
              }}
            />
            <Bar
              dataKey="received"
              stackId="income"
              fill={COLOR}
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
            <Bar
              dataKey="expected"
              stackId="income"
              fill="var(--card)"
              stroke={COLOR}
              strokeWidth={2}
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
