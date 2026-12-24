// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, type CoverageUnit } from "@tego/core";

type CoverageGaugeProps = {
  readonly unit: CoverageUnit;
  /** The formatted cap ("Cap ₲228.3 M"), shown under its mark; the cap is public, so it's never hidden. */
  readonly capLabel: string | undefined;
};

/**
 * One bar per person at an institution (design system §6): covered, used to pay debts, and uncovered, with a
 * mark at the cap. It's decorative: the same amounts are always next to it as text.
 */
export function CoverageGauge({ unit, capLabel }: CoverageGaugeProps) {
  const cap = unit.cap.type === "limited" ? unit.cap.amount.amount : undefined;
  const scale = Decimal.max(unit.total.amount, cap ?? 0);
  const toPercent = (amount: Decimal): string =>
    scale.isZero() ? "0%" : `${amount.dividedBy(scale).times(100).toFixed(2)}%`;
  const segments = [
    { key: "covered", amount: unit.covered.amount, className: "bg-covered" },
    { key: "uncovered", amount: unit.uncovered.amount, className: "bg-uncovered" },
    { key: "netted", amount: unit.netted.amount, className: "bg-neutral-data" },
  ].filter(({ amount }) => !amount.isZero());
  const capPosition = cap === undefined ? undefined : toPercent(cap);
  const isCapPastMiddle = cap?.times(2).greaterThan(scale) === true;
  return (
    <div aria-hidden className="flex flex-col gap-1">
      <div className="relative py-1">
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
          {segments.map(({ key, amount, className }) => (
            <div key={key} className={className} style={{ width: toPercent(amount) }} />
          ))}
        </div>
        {capPosition === undefined ? null : (
          <div
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
            style={{ left: capPosition }}
          />
        )}
      </div>
      {capPosition === undefined || capLabel === undefined ? null : (
        <div className="relative h-4 text-meta text-muted-foreground">
          <span
            className={`absolute whitespace-nowrap ${isCapPastMiddle ? "-translate-x-full" : ""}`}
            style={{ left: capPosition }}
          >
            {capLabel}
          </span>
        </div>
      )}
    </div>
  );
}
