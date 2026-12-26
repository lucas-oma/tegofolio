// SPDX-License-Identifier: AGPL-3.0-only
import { InvariantViolationError, isInstitutionType, type IsoDate } from "@tego/core";
import { fxRates, institutions, loadInsuranceRulesData, type Database } from "@tego/db";
import { and, asc, desc, eq, inArray, isNull, lte, notInArray } from "drizzle-orm";

import { type CalculatorData } from "./calculator-data";

/** Reads the public reference data of the enabled countries. Nothing here belongs to a household. */
export async function loadCalculatorData(
  db: Database,
  options: { readonly jurisdictionCodes: readonly string[]; readonly asOf: IsoDate },
): Promise<CalculatorData> {
  const { asOf } = options;
  const jurisdictionCodes = [...options.jurisdictionCodes];
  const [rules, institutionRows, rates] = await Promise.all([
    loadInsuranceRulesData(db),
    db
      .select()
      .from(institutions)
      .where(
        and(
          eq(institutions.origin, "pack"),
          isNull(institutions.tenantId),
          isNull(institutions.deletedAt),
          inArray(institutions.jurisdictionCode, jurisdictionCodes),
          notInArray(institutions.status, ["closed", "merged"]),
        ),
      )
      .orderBy(asc(institutions.name)),
    db
      .selectDistinctOn([fxRates.base, fxRates.quote], {
        base: fxRates.base,
        quote: fxRates.quote,
        rate: fxRates.rate,
        rateDate: fxRates.rateDate,
        source: fxRates.source,
      })
      .from(fxRates)
      .where(and(eq(fxRates.origin, "provider"), isNull(fxRates.tenantId), lte(fxRates.rateDate, asOf)))
      .orderBy(asc(fxRates.base), asc(fxRates.quote), desc(fxRates.rateDate)),
  ]);
  return {
    rules,
    institutions: institutionRows.map(({ id, name, type, packKey, groupKey, jurisdictionCode, status }) => {
      if (!isInstitutionType(type) || packKey === null) {
        throw new InvariantViolationError("unknown_institution_type", `Unexpected pack institution: ${name}`);
      }
      return {
        institutionId: id,
        name,
        type,
        packKey,
        groupKey,
        jurisdiction: jurisdictionCode,
        hasFailed: status === "in_resolution" || status === "in_liquidation",
      };
    }),
    rates,
  };
}
