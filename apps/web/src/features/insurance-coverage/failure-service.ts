// SPDX-License-Identifier: AGPL-3.0-only
import { simulateFailure, type FailureOutcome, type IsoDate } from "@tego/core";

import { type PositionWithBalance } from "../balances/balance-repository";
import { type InstitutionResolution } from "../resolutions/resolution-repository";
import { type NamedInstitution } from "./coverage-repository";
import {
  type HouseholdCoverage,
  type HouseholdHolding,
  type InstitutionCoverage,
  type OwnOnlyCoverage,
} from "./coverage-service";
import { type AppliedScheme } from "./evaluate-scheme-group";

/** An institution whose failure can be simulated. */
export type FailureCandidate = { readonly institutionKey: string; readonly name: string };

/** What would happen under one scheme; an institution can hold money covered by more than one. */
export type SchemeFailureOutcome = FailureOutcome & {
  readonly coverage: InstitutionCoverage;
  /** `undefined` when no scheme covers the institution. */
  readonly applied: AppliedScheme | undefined;
};

export type FailureSimulation = FailureCandidate & {
  readonly resolutionDate: IsoDate;
  /** Set when it already failed: these are then the real failure's estimates. */
  readonly resolution: InstitutionResolution | undefined;
  readonly outcomes: readonly SchemeFailureOutcome[];
  /** The institution, or each one of its group the household has money at. */
  readonly institutions: readonly NamedInstitution[];
  /** Issued by the institution but held elsewhere (e.g. its bonds at a broker), so not insured here. */
  readonly heldElsewhere: readonly HouseholdHolding[];
  /** Reached by the household's own coverage, though no official scheme is known. */
  readonly ownOnly: readonly OwnOnlyCoverage[];
  readonly debts: readonly HouseholdHolding[];
  /** Positions whose coverage can't be worked out yet, so the amounts are partial. */
  readonly undetermined: readonly PositionWithBalance[];
  /** Insured deposits bought from another holder, whose payout can take longer. */
  readonly secondaryMarket: readonly PositionWithBalance[];
};

const isSameInstitution = (institution: NamedInstitution | undefined, institutionKey: string): boolean =>
  institution !== undefined &&
  (institution.institutionId === institutionKey || institution.groupKey === institutionKey);

/** Every institution that holds or owes the household money, by name. */
export function listFailureCandidates(coverage: HouseholdCoverage): readonly FailureCandidate[] {
  const candidates = new Map(
    coverage.institutions.map(({ institutionKey, name }) => [institutionKey, { institutionKey, name }]),
  );
  for (const { instrumentType, issuer } of coverage.holdings) {
    if (instrumentType === "liability" || issuer === undefined) continue;
    if ([...candidates.keys()].some((key) => isSameInstitution(issuer, key))) continue;
    const { institutionId, name } = issuer;
    candidates.set(institutionId, { institutionKey: institutionId, name });
  }
  return [...candidates.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * What the household would get back, how and when, if an institution failed on the coverage's date
 * (ADR-0027 §5). It changes nothing. `undefined` if the household has no money there.
 */
export function simulateInstitutionFailure(
  coverage: HouseholdCoverage,
  institutionKey: string,
): FailureSimulation | undefined {
  const candidate = listFailureCandidates(coverage).find((entry) => entry.institutionKey === institutionKey);
  if (candidate === undefined) return undefined;

  const evaluations = coverage.institutions.filter((entry) => entry.institutionKey === institutionKey);
  const resolution = [...coverage.frozen.values()].find(
    ({ institutionId }) => institutionId === institutionKey,
  );
  const outcomes = evaluations.flatMap((entry): SchemeFailureOutcome[] => {
    const applied = entry.isMember ? entry.applied : undefined;
    const [first] = entry.units;
    if (first === undefined) return [];
    const outcome = simulateFailure({
      units: entry.units,
      currency: first.total.currency,
      rules: applied?.version,
      resolutionDate: entry.resolution?.resolutionDate ?? coverage.asOf,
    });
    return [{ ...outcome, coverage: entry, applied }];
  });

  const evaluated = outcomes.flatMap((outcome) =>
    outcome.coverage.units.flatMap(({ positions }) => positions),
  );
  const evaluatedIds = new Set(evaluated.map(({ positionId }) => positionId));
  const undeterminedIds = new Set(coverage.undetermined.map(({ positionId }) => positionId));
  const issued = coverage.holdings.filter(({ issuer }) => isSameInstitution(issuer, institutionKey));
  const findPositions = (ids: Iterable<string>): readonly PositionWithBalance[] =>
    [...new Set(ids)].flatMap((id) => coverage.positions.get(id) ?? []);

  return {
    ...candidate,
    resolutionDate: resolution?.resolutionDate ?? coverage.asOf,
    resolution,
    outcomes,
    institutions: [
      ...new Map(
        issued.flatMap(({ issuer }) => (issuer === undefined ? [] : [[issuer.institutionId, issuer]])),
      ).values(),
    ],
    heldElsewhere: issued.filter(
      ({ positionId, instrumentType }) =>
        instrumentType !== "liability" && !evaluatedIds.has(positionId) && !undeterminedIds.has(positionId),
    ),
    ownOnly: coverage.ownOnly.filter((entry) => entry.institutionKey === institutionKey),
    debts: issued.filter(({ instrumentType }) => instrumentType === "liability"),
    undetermined: findPositions(
      coverage.holdings
        .filter(
          ({ positionId, issuer, holder }) =>
            undeterminedIds.has(positionId) &&
            (isSameInstitution(issuer, institutionKey) || isSameInstitution(holder, institutionKey)),
        )
        .map(({ positionId }) => positionId),
    ),
    secondaryMarket: findPositions(
      evaluated.filter(({ covered }) => !covered.amount.isZero()).map(({ positionId }) => positionId),
    ).filter(({ isSecondaryMarketAcquisition }) => isSecondaryMarketAcquisition),
  };
}
