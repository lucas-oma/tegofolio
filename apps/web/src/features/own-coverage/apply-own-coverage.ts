// SPDX-License-Identifier: AGPL-3.0-only
import {
  evaluateOwnCoverage,
  type CurrencyCode,
  type ExchangeRate,
  type IsoDate,
  type OwnCoverage,
  type OwnCoveredPart,
  type UncoveredPart,
  type UndeterminedReason,
} from "@tego/core";

import { type StoredOwnCoverage } from "./own-coverage-repository";

/** Money official coverage leaves out on one date: today, or the day an institution failed. */
export type UncoveredMoment = { readonly asOf: IsoDate; readonly parts: readonly UncoveredPart[] };

type CurrencyPair = { readonly base: CurrencyCode; readonly quote: CurrencyCode };

const appliesTo = (stored: StoredOwnCoverage, { institution, accountId }: UncoveredPart): boolean =>
  stored.institutionIds.includes(institution.institutionId) || stored.accountIds.includes(accountId);

/** The rates needed to apply each coverage to the money it reaches. */
export function listOwnCoveragePairs(
  stored: readonly StoredOwnCoverage[],
  { asOf, parts }: UncoveredMoment,
): readonly CurrencyPair[] {
  const pairs = new Map<string, CurrencyPair>();
  for (const entry of stored) {
    if (entry.effectiveFrom > asOf || (entry.effectiveTo !== undefined && entry.effectiveTo < asOf)) continue;
    for (const part of parts) {
      const quote = part.amount.currency;
      if (quote === entry.currency || part.amount.amount.isZero() || !appliesTo(entry, part)) continue;
      if (!entry.version.coveredInstrumentTypes.includes(part.instrumentType)) continue;
      pairs.set(`${entry.currency}/${quote}`, { base: entry.currency, quote });
    }
  }
  return [...pairs.values()];
}

/** Applies the household's own coverages, in the order it added them, to what official coverage leaves. */
export function applyOwnCoverage(
  stored: readonly StoredOwnCoverage[],
  { asOf, parts }: UncoveredMoment,
  rates: readonly ExchangeRate[],
): {
  readonly partsById: ReadonlyMap<string, OwnCoveredPart>;
  readonly undetermined: readonly { readonly partId: string; readonly reason: UndeterminedReason }[];
  readonly ratesUsed: readonly ExchangeRate[];
} {
  const coverages = stored.map(
    ({ id, name, version, currency, institutionIds, accountIds }): OwnCoverage => ({
      scheme: {
        id,
        jurisdiction: "",
        name,
        law: "",
        administrator: "",
        source: {},
        versions: [version],
        overrides: [],
      },
      currency,
      institutionIds: new Set(institutionIds),
      accountIds: new Set(accountIds),
    }),
  );
  const result = evaluateOwnCoverage({ coverages, parts, asOf, rates });
  return {
    partsById: new Map(result.parts.map((part) => [part.partId, part])),
    undetermined: result.undetermined,
    ratesUsed: result.ratesUsed,
  };
}
