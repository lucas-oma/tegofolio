// SPDX-License-Identifier: AGPL-3.0-only
import { type CoverageUnit, type UncoveredReason } from "./coverage-types";
import { type ExposureAmount } from "./exposure";
import { type InstitutionStatus } from "./ledger-vocabulary";
import { isZeroMoney, sumMoney, type Money } from "./money";
import { createRate, type Rate } from "./rate";

/** What a household is alerted about (ADR-0027 §4). */
export const ALERT_RULES = [
  "over_cap",
  "no_coverage",
  "institution_concentration",
  "subordinated_debt",
  "institution_status",
  "institution_status_corrected",
  "missed_payment",
] as const;
export type AlertRule = (typeof ALERT_RULES)[number];

/** Shares of net worth above which a household is alerted. `undefined` switches the rule off. */
export type AlertThresholds = {
  readonly concentration: Rate | undefined;
  readonly subordinated: Rate | undefined;
};

/** Used until a household sets its own. They're a starting point, not a recommendation. */
export const DEFAULT_ALERT_THRESHOLDS = {
  concentration: createRate("0.5"),
  subordinated: createRate("0.1"),
} as const satisfies AlertThresholds;

export type AlertRulesInput = {
  readonly units: readonly (Pick<
    CoverageUnit,
    "institutionKey" | "ownerId" | "accountId" | "ownershipCategory" | "uncoveredByReason"
  > & {
    /** What the household's own coverage takes of the uncovered amount. It never solves an alert (ADR-0030). */
    readonly ownCovered?: Money | undefined;
  })[];
  /** `false` when some coverage couldn't be worked out. */
  readonly isCoverageComplete: boolean;
  /** `undefined` when an exchange rate is missing. */
  readonly exposure:
    | {
        readonly institutions: readonly (ExposureAmount & { readonly institutionKey: string })[];
        readonly subordinated: ExposureAmount;
      }
    | undefined;
  /** The status in effect at each institution where the household has something. */
  readonly statuses: readonly {
    readonly institutionId: string;
    readonly eventId: string;
    readonly status: InstitutionStatus;
  }[];
  /** Official statuses the household was alerted about that were withdrawn as mistaken. */
  readonly correctedStatuses: AlertRulesInput["statuses"];
  readonly missedPayments: readonly {
    readonly cashflowId: string;
    readonly positionId: string;
    readonly amount: Money;
  }[];
  readonly thresholds: AlertThresholds;
};

/** Something to tell the household. */
export type AlertFinding = {
  readonly rule: AlertRule;
  /** Identifies the cause, so the same one never gives two alerts. */
  readonly dedupeKey: string;
  readonly institutionKey?: string | undefined;
  readonly ownerId?: string | undefined;
  readonly positionId?: string | undefined;
  readonly amount?: Money | undefined;
  readonly ownCovered?: Money | undefined;
  readonly share?: Rate | undefined;
  readonly status?: InstitutionStatus | undefined;
};

const OVER_CAP_REASONS: readonly UncoveredReason[] = ["over_cap", "over_sub_cap", "over_global_limit"];

/**
 * Checks every rule against a household's coverage, exposure, institutions and payments. Rules whose data is
 * incomplete come back in `uncheckedRules`: what they find still counts, but an alert they no longer find
 * can't be taken as solved.
 */
export function evaluateAlertRules(input: AlertRulesInput): {
  readonly findings: readonly AlertFinding[];
  readonly uncheckedRules: readonly AlertRule[];
} {
  const findings: AlertFinding[] = [];
  const add = (finding: Omit<AlertFinding, "dedupeKey">, cause: readonly (string | null)[]): void => {
    findings.push({ ...finding, dedupeKey: [finding.rule, ...cause.map((part) => part ?? "")].join("/") });
  };

  for (const unit of input.units) {
    const { institutionKey, ownerId, accountId, ownershipCategory } = unit;
    const addUncovered = (rule: "over_cap" | "no_coverage", reasons: readonly UncoveredReason[]): void => {
      const amounts = unit.uncoveredByReason
        .filter(({ reason }) => reasons.includes(reason))
        .map(({ amount }) => amount);
      const [first] = amounts;
      if (first === undefined) return;
      const amount = sumMoney(amounts, first.currency);
      if (isZeroMoney(amount)) return;
      const ownCovered =
        unit.ownCovered === undefined || isZeroMoney(unit.ownCovered) ? undefined : unit.ownCovered;
      add({ rule, institutionKey, ownerId: ownerId ?? undefined, amount, ownCovered }, [
        institutionKey,
        ownerId,
        accountId,
        ownershipCategory,
      ]);
    };
    addUncovered("over_cap", OVER_CAP_REASONS);
    addUncovered("no_coverage", ["institution_not_member"]);
  }

  const { concentration, subordinated } = input.thresholds;
  const isAbove = (share: Rate | undefined, threshold: Rate | undefined): share is Rate =>
    share !== undefined && threshold !== undefined && share.greaterThan(threshold);
  for (const { institutionKey, total, shareOfNetWorth } of input.exposure?.institutions ?? []) {
    if (!isAbove(shareOfNetWorth, concentration)) continue;
    add({ rule: "institution_concentration", institutionKey, amount: total, share: shareOfNetWorth }, [
      institutionKey,
    ]);
  }
  const subordinatedDebt = input.exposure?.subordinated;
  if (isAbove(subordinatedDebt?.shareOfNetWorth, subordinated)) {
    const { total, shareOfNetWorth } = subordinatedDebt;
    add({ rule: "subordinated_debt", amount: total, share: shareOfNetWorth }, []);
  }

  for (const { institutionId, eventId, status } of input.statuses) {
    if (status === "active") continue;
    add({ rule: "institution_status", institutionKey: institutionId, status }, [institutionId, eventId]);
  }
  for (const { institutionId, eventId, status } of input.correctedStatuses) {
    add({ rule: "institution_status_corrected", institutionKey: institutionId, status }, [
      institutionId,
      eventId,
    ]);
  }
  for (const { cashflowId, positionId, amount } of input.missedPayments) {
    add({ rule: "missed_payment", positionId, amount }, [cashflowId]);
  }

  return {
    findings,
    uncheckedRules: ALERT_RULES.filter((rule) => {
      if (rule === "over_cap" || rule === "no_coverage") return !input.isCoverageComplete;
      if (rule === "institution_concentration" || rule === "subordinated_debt") {
        return input.exposure === undefined;
      }
      return false;
    }),
  };
}
