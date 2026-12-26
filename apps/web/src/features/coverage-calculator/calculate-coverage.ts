// SPDX-License-Identifier: AGPL-3.0-only
/* The public calculator's math (ADR-0034). It runs in the visitor's browser: no server code here. */
import {
  Decimal,
  findSchemeForPosition,
  sumMoney,
  type CoverageAmounts,
  type CoverageDebt,
  type CoverageError,
  type CoverageOwner,
  type CoveragePosition,
  type ExchangeRate,
  type InstrumentType,
  type IsoDate,
  type Money,
  type SupervisedInstitution,
  type UndeterminedReason,
} from "@tego/core";
import { type InsuranceRules } from "@tego/jurisdictions-schema";

import {
  evaluateSchemeGroup,
  type CoverageGroup,
  type EvaluatedUnit,
} from "../insurance-coverage/evaluate-scheme-group";

/** A product the visitor entered. The amounts are the whole product's, also when it's shared. */
export type CalculatorLine = {
  readonly lineId: string;
  readonly institution: SupervisedInstitution & { readonly name: string };
  readonly instrumentType: InstrumentType;
  readonly amount: Money;
  /** How many people own it in equal parts, the visitor included. */
  readonly ownerCount: number;
  /** What the visitor owes at the same institution. */
  readonly debt: Money | undefined;
  readonly ownershipCategory: string | undefined;
};

export type CalculatedInstitution = {
  readonly institutionKey: string;
  readonly name: string;
  readonly jurisdictionCode: string;
  readonly schemeId: string;
  readonly isMember: boolean;
  /** Only the visitor's part: one per ownership category or joint account. */
  readonly units: readonly EvaluatedUnit[];
};

export type CalculatedCoverage = {
  /** Those with uncovered money first, then by name. */
  readonly institutions: readonly CalculatedInstitution[];
  /** One per currency; amounts in different currencies are never added up. */
  readonly totals: readonly CoverageAmounts[];
  readonly undetermined: readonly {
    readonly lineId: string;
    readonly reason: UndeterminedReason | CoverageError["code"];
  }[];
  readonly ratesUsed: readonly ExchangeRate[];
};

const VISITOR = "visitor";

/** How much of what the visitor entered is covered on `asOf`, by the same rules the signed-in pages use. */
export function calculateCoverage(options: {
  readonly lines: readonly CalculatorLine[];
  readonly rules: InsuranceRules;
  readonly rates: readonly ExchangeRate[];
  readonly asOf: IsoDate;
}): CalculatedCoverage {
  const { lines, rules, rates, asOf } = options;
  const schemes = rules.schemes.map(({ scheme }) => scheme);
  const groups = new Map<
    string,
    CoverageGroup & {
      readonly members: Set<string>;
      readonly positions: CoveragePosition[];
      readonly debts: CoverageDebt[];
    }
  >();
  const undetermined: CalculatedCoverage["undetermined"][number][] = [];

  /** The group of the scheme that answers for a product, or `undefined` when no rules reach `asOf`. */
  const findGroup = (institution: SupervisedInstitution, instrumentType: InstrumentType) => {
    const assignment = findSchemeForPosition({
      schemes,
      asOf,
      instrumentType,
      issuer: institution,
      holder: institution,
    });
    const stored = rules.schemes.find(({ scheme }) => scheme.id === assignment?.scheme.id);
    if (assignment === undefined || stored === undefined) return undefined;
    const group = groups.get(stored.scheme.id) ?? {
      asOf,
      stored,
      members: new Set<string>(),
      positions: [],
      debts: [],
    };
    groups.set(stored.scheme.id, group);
    if (assignment.isMember) group.members.add(institution.institutionId);
    return group;
  };

  for (const { lineId, institution, instrumentType, amount, debt, ...line } of lines) {
    const group = findGroup(institution, instrumentType);
    if (group === undefined) {
      undetermined.push({ lineId, reason: "missing_scheme_version" });
      continue;
    }
    const { ownershipCategory } = line;
    group.positions.push({
      positionId: lineId,
      accountId: lineId,
      institution,
      instrumentType,
      owners: listOwners(lineId, line.ownerCount),
      principal: amount,
      marketValue: amount,
      ownershipCategory,
    });
    if (debt === undefined) continue;
    findGroup(institution, "liability")?.debts.push({
      debtId: `${lineId}/debt`,
      accountId: lineId,
      institution,
      owners: listOwners(lineId, 1),
      amount: debt,
      ownershipCategory,
    });
  }

  const ownerCountByLine = new Map(lines.map(({ lineId, ownerCount }) => [lineId, ownerCount]));
  const institutions: CalculatedInstitution[] = [];
  const ratesUsed = new Set<ExchangeRate>();
  for (const group of groups.values()) {
    if (group.positions.length === 0) continue; // only debts: nothing to cover
    const evaluation = evaluateSchemeGroup({
      group,
      parameterSeries: rules.parameterSeries,
      exclusions: [],
      rates,
      getUnitFraction: ({ ownerId, accountId }) =>
        new Decimal(1).dividedBy(ownerId === null ? (ownerCountByLine.get(accountId ?? "") ?? 1) : 1),
    });
    if (!evaluation.ok) {
      const { code } = evaluation.error;
      undetermined.push(...group.positions.map(({ positionId }) => ({ lineId: positionId, reason: code })));
      continue;
    }
    const { coverage, units } = evaluation.value;
    for (const rate of coverage.ratesUsed) ratesUsed.add(rate);
    const isVisitors = ({ ownerId }: { readonly ownerId: string | null }): boolean =>
      ownerId === null || ownerId === VISITOR;
    undetermined.push(
      ...coverage.undetermined
        .filter(isVisitors)
        .map(({ positionId, reason }) => ({ lineId: positionId, reason })),
    );
    const visitorUnits = units.filter(isVisitors);
    for (const institutionKey of new Set(visitorUnits.map((unit) => unit.institutionKey))) {
      const matching = lines
        .map(({ institution }) => institution)
        .filter(
          ({ institutionId, groupKey }) => institutionId === institutionKey || groupKey === institutionKey,
        );
      institutions.push({
        institutionKey,
        name: [...new Set(matching.map(({ name }) => name))].join(" · "),
        jurisdictionCode: group.stored.scheme.jurisdiction,
        schemeId: group.stored.scheme.id,
        isMember: matching.some(({ institutionId }) => group.members.has(institutionId)),
        units: visitorUnits.filter((unit) => unit.institutionKey === institutionKey),
      });
    }
  }

  const hasUncovered = ({ units }: CalculatedInstitution): boolean =>
    units.some(({ uncovered }) => !uncovered.amount.isZero());
  return {
    institutions: institutions.sort(
      (a, b) => Number(hasUncovered(b)) - Number(hasUncovered(a)) || a.name.localeCompare(b.name),
    ),
    totals: sumByCurrency(institutions.flatMap(({ units }) => units)),
    undetermined: [
      ...new Map(undetermined.map((entry) => [`${entry.lineId}/${entry.reason}`, entry])).values(),
    ],
    ratesUsed: [...ratesUsed],
  };
}

/** The visitor and, as separate people on each product, whoever shares it. */
function listOwners(lineId: string, ownerCount: number): readonly CoverageOwner[] {
  const shareFraction = new Decimal(1).dividedBy(ownerCount);
  return Array.from({ length: ownerCount }, (_, index) => ({
    ownerId: index === 0 ? VISITOR : `${lineId}/${String(index)}`,
    shareFraction,
  }));
}

function sumByCurrency(units: readonly CoverageAmounts[]): readonly CoverageAmounts[] {
  return [...new Set(units.map(({ total }) => total.currency))].map((currency) => {
    const sum = (bucket: keyof CoverageAmounts): Money =>
      sumMoney(
        units.filter(({ total }) => total.currency === currency).map((unit) => unit[bucket]),
        currency,
      );
    return {
      total: sum("total"),
      covered: sum("covered"),
      netted: sum("netted"),
      uncovered: sum("uncovered"),
    };
  });
}
