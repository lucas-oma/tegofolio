// SPDX-License-Identifier: AGPL-3.0-only
import { allocateMoney, roundMoneyParts } from "./allocate-money";
import { type CoverageInstitution, type CoverageUnit, type PositionCoverage } from "./coverage-types";
import { type Decimal } from "./decimal";
import { type InstrumentType } from "./instrument-type";
import { type InsuranceScheme, type SchemeVersion } from "./insurance-scheme";
import { type IsoDate } from "./iso-date";
import { isZeroMoney, sumMoney, type Money } from "./money";
import { getSchemeVersionAt, isSchemeMember } from "./scheme-rules";

/** An institution and the jurisdiction whose schemes can cover it. */
export type SupervisedInstitution = CoverageInstitution & { readonly jurisdiction: string };

/** The scheme that answers for a position, and the institution whose failure it insures against. */
export type SchemeAssignment = {
  readonly scheme: InsuranceScheme;
  readonly institution: SupervisedInstitution;
  /** `false` when no scheme covers the institution; the scheme is then only its country's reference. */
  readonly isMember: boolean;
};

/**
 * Which scheme answers for a position on `asOf` (ADR-0027 §3): deposits follow their issuer; custody
 * protection (a scheme based on market value) follows the institution that holds the account. A scheme
 * that covers the product wins over one that only has the institution as a member.
 *
 * `undefined` when no scheme data of the issuer's jurisdiction reaches `asOf`, so nothing can be said.
 */
export function findSchemeForPosition(options: {
  readonly schemes: readonly InsuranceScheme[];
  readonly asOf: IsoDate;
  readonly instrumentType: InstrumentType;
  readonly issuer: SupervisedInstitution;
  readonly holder: SupervisedInstitution;
}): SchemeAssignment | undefined {
  const { instrumentType, issuer, holder } = options;
  const inForce = options.schemes.flatMap((scheme) => {
    const version = getSchemeVersionAt(scheme, options.asOf);
    return version === undefined ? [] : [{ scheme, version }];
  });
  const isCustody = (version: SchemeVersion): boolean => version.coveredBase === "market_value";
  const depositsFirst = [
    ...inForce.filter(({ version }) => !isCustody(version)),
    ...inForce.filter(({ version }) => isCustody(version)),
  ];

  const members = depositsFirst.flatMap(({ scheme, version }) => {
    const institution = isCustody(version) ? holder : issuer;
    return scheme.jurisdiction === institution.jurisdiction && isSchemeMember(version, institution)
      ? [{ scheme, version, institution }]
      : [];
  });
  const member =
    members.find(({ version }) => version.coveredInstrumentTypes.includes(instrumentType)) ?? members[0];
  if (member !== undefined) {
    return { scheme: member.scheme, institution: member.institution, isMember: true };
  }
  const reference = depositsFirst.find(({ scheme }) => scheme.jurisdiction === issuer.jurisdiction);
  return reference === undefined
    ? undefined
    : { scheme: reference.scheme, institution: issuer, isMember: false };
}

/**
 * The part of a unit that belongs to the household, from 0 to 1, when a scheme covers a joint account as a
 * whole and one of its owners is outside the household. The parts still add up exactly; the cap stays whole.
 */
export function takeCoverageUnitFraction(unit: CoverageUnit, fraction: Decimal): CoverageUnit {
  if (fraction.equals(1)) return unit;
  const { currency } = unit.total;
  const zero = sumMoney([], currency);
  const partAt = (parts: readonly Money[], index: number): Money => parts[index] ?? zero;

  const wholes = [unit.covered, unit.netted, ...unit.uncoveredByReason.map(({ amount }) => amount)];
  const parts = roundMoneyParts(
    wholes.map(({ amount }) => amount.times(fraction)),
    currency,
  );
  const covered = partAt(parts, 0);
  const netted = partAt(parts, 1);
  const uncovered = sumMoney(parts.slice(2), currency);
  const allocate = (whole: Money, bucket: "covered" | "netted" | "uncovered"): readonly Money[] =>
    allocateMoney(
      whole,
      unit.positions.map((position) => position[bucket].amount),
    );
  const coveredParts = allocate(covered, "covered");
  const nettedParts = allocate(netted, "netted");
  const uncoveredParts = allocate(uncovered, "uncovered");

  return {
    ...unit,
    total: sumMoney(parts, currency),
    covered,
    netted,
    uncovered,
    uncoveredByReason: unit.uncoveredByReason
      .map(({ reason }, index) => ({ reason, amount: partAt(parts, index + 2) }))
      .filter(({ amount }) => !isZeroMoney(amount)),
    positions: unit.positions.map(({ positionId }, index): PositionCoverage => {
      const amounts = {
        covered: partAt(coveredParts, index),
        netted: partAt(nettedParts, index),
        uncovered: partAt(uncoveredParts, index),
      };
      return { positionId, ...amounts, total: sumMoney(Object.values(amounts), currency) };
    }),
  };
}
