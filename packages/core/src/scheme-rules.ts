// SPDX-License-Identifier: AGPL-3.0-only
import { type CurrencyCode } from "./currency";
import { type DomainError } from "./domain-error";
import { type InstitutionType } from "./institution-type";
import {
  type CapRule,
  type InsuranceScheme,
  type ParameterSeries,
  type ParameterValue,
  type SchemeOverride,
  type SchemeVersion,
} from "./insurance-scheme";
import { type IsoDate } from "./iso-date";
import { multiplyMoney, roundMoney, type Money } from "./money";
import { err, ok, type Result } from "./result";

/** A cap worked out for a date. */
export type ResolvedCap =
  { readonly type: "unlimited" } | { readonly type: "limited"; readonly amount: Money };

/** The parameter series behind a cap has no value for the date. */
export type MissingParameterValueError = DomainError<"missing_parameter_value">;

type EffectivePeriod = { readonly effectiveFrom: IsoDate; readonly effectiveTo?: IsoDate | undefined };

/** Whether `period` includes `asOf` (both ends inclusive). */
function isInEffect(period: EffectivePeriod, asOf: IsoDate): boolean {
  return period.effectiveFrom <= asOf && (period.effectiveTo === undefined || asOf <= period.effectiveTo);
}

/** The scheme's rules on `asOf`, or `undefined` when its data doesn't reach that date. */
export function getSchemeVersionAt(scheme: InsuranceScheme, asOf: IsoDate): SchemeVersion | undefined {
  return scheme.versions.find((version) => isInEffect(version, asOf));
}

/** Overrides active on `asOf`. */
export function getSchemeOverridesAt(scheme: InsuranceScheme, asOf: IsoDate): readonly SchemeOverride[] {
  return scheme.overrides.filter((override) => isInEffect(override, asOf));
}

/** The value of a parameter series on `asOf`, or `undefined` when its data doesn't reach that date. */
export function getParameterValueAt(
  parameterSeries: readonly ParameterSeries[],
  seriesId: string,
  asOf: IsoDate,
): ParameterValue | undefined {
  return parameterSeries.find(({ id }) => id === seriesId)?.values.find((entry) => isInEffect(entry, asOf));
}

/** The currency a cap is set in; `undefined` for unlimited caps. */
export function getCapCurrency(cap: CapRule): CurrencyCode | undefined {
  switch (cap.type) {
    case "fixed":
      return cap.amount.currency;
    case "parameter_multiple":
      return cap.currency;
    case "unlimited":
      return undefined;
  }
}

/** Works out `cap` on `asOf`, rounded down to whole minor units so coverage never exceeds it. */
export function getCapAt(
  cap: CapRule,
  options: { readonly parameterSeries: readonly ParameterSeries[]; readonly asOf: IsoDate },
): Result<ResolvedCap, MissingParameterValueError> {
  switch (cap.type) {
    case "unlimited":
      return ok({ type: "unlimited" });
    case "fixed":
      return ok({ type: "limited", amount: roundMoney(cap.amount, { mode: "down" }) });
    case "parameter_multiple": {
      const value = getParameterValueAt(options.parameterSeries, cap.parameterSeriesId, options.asOf);
      if (value === undefined) {
        return err({
          code: "missing_parameter_value",
          details: { parameterSeriesId: cap.parameterSeriesId, asOf: options.asOf },
        });
      }
      return ok({
        type: "limited",
        amount: roundMoney(multiplyMoney(value.amount, cap.multiplier), { mode: "down" }),
      });
    }
  }
}

/** Whether the scheme covers an institution: an explicit override wins over the institution's type. */
export function isSchemeMember(
  version: SchemeVersion,
  institution: { readonly type: InstitutionType; readonly packKey?: string | undefined },
): boolean {
  const override = version.memberOverrides.find(({ institutionId }) => institutionId === institution.packKey);
  return override?.isMember ?? version.memberInstitutionTypes.includes(institution.type);
}
