// SPDX-License-Identifier: AGPL-3.0-only
import { Decimal, FIXED_RATE_INSTRUMENT_TYPES, type InstrumentType } from "@tego/core";
import { getInstrumentAliasLabel, listInstrumentAliases } from "@tego/jurisdictions-loader/catalog";

import { type DepositProductOption } from "./components/add-deposit-form";
import { GENERIC_DEPOSIT_DEFAULTS, type DepositFormDefaults } from "./deposit-defaults";

type TermDefaults = NonNullable<ReturnType<typeof listInstrumentAliases>[number]["termDefaults"]>;

const toPercent = (fraction: string): string => new Decimal(fraction).times(100).toFixed();

/** Pack defaults as the form shows them (percentages for rates and fractions). */
function toFormDefaults(defaults: TermDefaults): DepositFormDefaults {
  const rule = defaults.earlyRedemption;
  return {
    couponFrequency: defaults.couponFrequency,
    dayCount: defaults.dayCount,
    compounding: defaults.compounding,
    businessDayConvention: defaults.businessDayConvention,
    earlyRedemptionType: rule.type,
    penaltyDays: rule.type === "forfeit_interest_days" ? String(rule.days) : "",
    penaltyRatePercent: rule.type === "reduced_rate" ? toPercent(rule.rate) : "",
    penaltyFractionPercent: rule.type === "forfeit_accrued_fraction" ? toPercent(rule.fraction) : "",
  };
}

/**
 * Fixed-rate products to offer for an account: the institution's pack products (with their usual terms),
 * then the generic fixed-rate types. Generic ones take the defaults of the pack's product of the same type,
 * when there is one.
 */
export function listDepositProductOptions(options: {
  readonly jurisdictionCode: string | null;
  readonly language: string;
  readonly translateType: (type: InstrumentType) => string;
}): DepositProductOption[] {
  const aliases =
    options.jurisdictionCode === null
      ? []
      : listInstrumentAliases(options.jurisdictionCode).filter(({ instrumentType }) =>
          FIXED_RATE_INSTRUMENT_TYPES.some((type) => type === instrumentType),
        );
  const local: DepositProductOption[] = aliases.map(({ id, instrumentType, termDefaults }) => ({
    value: `${instrumentType}:${id}`,
    label:
      getInstrumentAliasLabel({
        jurisdictionCode: options.jurisdictionCode ?? "",
        aliasKey: id,
        language: options.language,
      }) ?? options.translateType(instrumentType),
    group: "local",
    defaults: termDefaults === null ? null : toFormDefaults(termDefaults),
  }));
  const generic: DepositProductOption[] = FIXED_RATE_INSTRUMENT_TYPES.map((type) => {
    const sameType = aliases.find(
      ({ instrumentType, termDefaults }) => instrumentType === type && termDefaults !== null,
    );
    return {
      value: type,
      label: options.translateType(type),
      group: "generic",
      defaults: sameType?.termDefaults ? toFormDefaults(sameType.termDefaults) : GENERIC_DEPOSIT_DEFAULTS,
    };
  });
  return [...local, ...generic];
}
