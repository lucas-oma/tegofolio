// SPDX-License-Identifier: AGPL-3.0-only
export { assertNever } from "./assert-never";
export { type Brand } from "./brand";
export {
  getMinorUnits,
  isCurrencyCode,
  parseCurrencyCode,
  type CurrencyCode,
  type InvalidCurrencyCodeError,
} from "./currency";
export { ISO_4217_PUBLISHED_DATE } from "./currency-table";
export { Decimal, type DecimalInput } from "./decimal";
export { type DomainError } from "./domain-error";
export {
  parseEntityId,
  type AccountId,
  type ActivityId,
  type ClaimAssetId,
  type EntityId,
  type EntityKind,
  type ExpectedCashflowId,
  type FxRateId,
  type HouseholdMemberId,
  type InstitutionId,
  type InstrumentId,
  type InsurancePayoutId,
  type InvalidEntityIdError,
  type PositionId,
  type ResolutionEventId,
  type TenantId,
  type UserId,
} from "./entity-id";
export { InvariantViolationError } from "./invariant-violation-error";
export {
  addDays,
  addMonths,
  addYears,
  calculateDaysBetween,
  compareIsoDates,
  createIsoDate,
  getDayOfWeek,
  isAfter,
  isBefore,
  parseIsoDate,
  type DayOfWeek,
  type InvalidIsoDateError,
  type IsoDate,
} from "./iso-date";
export {
  addMoney,
  assertSameCurrency,
  compareMoney,
  createMoney,
  isNegativeMoney,
  isZeroMoney,
  multiplyMoney,
  negateMoney,
  roundMoney,
  subtractMoney,
  sumMoney,
  type Money,
  type RoundMoneyOptions,
} from "./money";
export { createSeededRandom, type RandomSource } from "./random";
export { COUNTRY_CODES, isCountryCode } from "./country-code";
export { calculateBreakdown, type Breakdown, type BreakdownItem } from "./breakdown";
export { createRate, fromPercent, toPercent, type Rate } from "./rate";
export { err, ok, type Result } from "./result";
export { DEFAULT_ROUNDING_MODE, type RoundingMode } from "./rounding-mode";
export { INSTITUTION_TYPES, isInstitutionType, type InstitutionType } from "./institution-type";
export {
  FIXED_RATE_INSTRUMENT_TYPES,
  INSTRUMENT_TYPES,
  isFixedRateInstrumentType,
  isInstrumentType,
  isIssuerObligation,
  type InstrumentType,
  PHYSICAL_ASSET_TYPES,
  UNIT_INSTRUMENT_TYPES,
  isPhysicalAsset,
} from "./instrument-type";
export {
  AGGREGATION_METHODS,
  COINSURANCE_BASES,
  COVERAGE_SCOPES,
  COVERED_BASES,
  DEBT_NETTING_RULES,
  DEPOSIT_PURPOSES,
  DEPOSITOR_EXCLUSIONS,
  FX_CONVERSION_DATES,
  JOINT_ACCOUNT_METHODS,
  PAYOUT_CURRENCY_RULES,
  PAYOUT_ORDERINGS,
  RESOLUTION_MECHANISMS,
  SCHEME_OVERRIDE_TYPES,
  type AggregationMethod,
  type CapFxConversionRule,
  type CapRule,
  type CoinsuranceBase,
  type CoinsuranceRule,
  type CoverageScope,
  type CoveredBase,
  type DebtNettingRule,
  type DepositorExclusion,
  type DepositPurpose,
  type FxConversionDate,
  type GlobalLimitRule,
  type InsuranceScheme,
  type JointAccountMethod,
  type MemberOverride,
  type OwnershipCategoryRule,
  type ParameterSeries,
  type ParameterValue,
  type PayoutCurrencyRule,
  type PayoutOrdering,
  type ResolutionMechanism,
  type SchemeOverride,
  type SchemeOverrideType,
  type SchemeVersion,
  type SourceReference,
  type SubCapRule,
} from "./insurance-scheme";
export {
  ACCOUNT_KINDS,
  ACTIVITY_TYPES,
  CASHFLOW_KINDS,
  CASHFLOW_STATUSES,
  isCashflowKind,
  isCashflowStatus,
  INSTITUTION_STATUSES,
  PAYOUT_DEBT_TREATMENTS,
  SENIORITIES,
  SHARE_TYPES,
  SNAPSHOT_SOURCES,
  TRACKING_MODES,
  VALUATION_MODES,
  type AccountKind,
  type ActivityType,
  type CashflowKind,
  type CashflowStatus,
  type InstitutionStatus,
  type PayoutDebtTreatment,
  type Seniority,
  type ShareType,
  type SnapshotSource,
  type TrackingMode,
  type ValuationMode,
} from "./ledger-vocabulary";
export {
  convertMoney,
  convertWithRates,
  createExchangeRate,
  isRateForPair,
  type ExchangeRate,
  type FxRateMismatchError,
} from "./fx";
export { calculateNetWorth, type MissingFxRateError, type NetWorth, type PositionBalance } from "./net-worth";
export {
  addBusinessDays,
  adjustDate,
  BUSINESS_DAY_CONVENTIONS,
  countBusinessDays,
  createBusinessDayCalendar,
  isBusinessDay,
  NO_HOLIDAYS_CALENDAR,
  type BusinessDayCalendar,
  type BusinessDayConvention,
} from "./business-day-calendar";
export { calculateYearFraction, DAY_COUNT_CONVENTIONS, type DayCountConvention } from "./day-count";
export {
  calculateAccruedInterest,
  COMPOUNDING_METHODS,
  COUPON_FREQUENCIES,
  EARLY_REDEMPTION_RULE_TYPES,
  generateCashflowSchedule,
  type CashflowPeriod,
  type CompoundingMethod,
  type CouponFrequency,
  type EarlyRedemptionRule,
  type FixedRateTerms,
  type InvalidTermsError,
} from "./fixed-income";
export {
  estimateEarlyRedemption,
  generateRolloverTerms,
  type EarlyRedemptionError,
  type EarlyRedemptionEstimate,
} from "./early-redemption";
export {
  classifyCashflowStatus,
  DEFAULT_MISSED_AFTER_DAYS,
  canKeepRecordedPayments,
  diffExpectedCashflows,
  planExpectedCashflows,
  type CashflowDiff,
  type PlannedCashflow,
  type StoredCashflow,
} from "./expected-cashflows";
export {
  calculateTwr,
  calculateXirr,
  type DatedAmount,
  type TwrError,
  type TwrPoint,
  type XirrError,
} from "./returns";
export {
  calculateFixedIncomeReturns,
  createFixedIncomeValuation,
  createSettledValuation,
  type SettlementPoint,
  type ExpectedPaymentInput,
  type FixedIncomeReturns,
  type FixedIncomeValuation,
  type ReceiptInput,
} from "./fixed-income-returns";
export { allocateMoney, roundMoneyParts } from "./allocate-money";
export {
  getParameterValueAt,
  getCapAt,
  getSchemeOverridesAt,
  getSchemeVersionAt,
  isSchemeMember,
  type MissingParameterValueError,
  type ResolvedCap,
} from "./scheme-rules";
export {
  UNCOVERED_REASONS,
  UNDETERMINED_REASONS,
  type CoverageAmounts,
  type CoverageDebt,
  type CoverageError,
  type CoverageExclusion,
  type CoverageInput,
  type CoverageInstitution,
  type CoverageOwner,
  type CoveragePayout,
  type CoveragePosition,
  type CoverageUnit,
  type MissingSchemeVersionError,
  type PositionCoverage,
  type SchemeCoverage,
  type UncoveredReason,
  type UndeterminedPosition,
  type UndeterminedReason,
} from "./coverage-types";
export { evaluateSchemeCoverage } from "./coverage";
export { calculateHouseholdFraction, type OwnershipShare } from "./ownership";
export {
  findSchemeForPosition,
  takeCoverageUnitFraction,
  type SchemeAssignment,
  type SupervisedInstitution,
} from "./coverage-assignment";
export {
  calculateExposure,
  type Exposure,
  type ExposureAmount,
  type ExposureHolding,
  type InstitutionExposure,
} from "./exposure";
export {
  findEffectiveResolution,
  findEffectiveStatusEvent,
  type InstitutionStatusEvent,
} from "./institution-status";
export {
  ALERT_RULES,
  DEFAULT_ALERT_THRESHOLDS,
  evaluateAlertRules,
  type AlertFinding,
  type AlertRule,
  type AlertRulesInput,
  type AlertThresholds,
} from "./alert-rules";
export {
  simulateFailure,
  type FailureOutcome,
  type FailureRules,
  type InsuranceTiming,
} from "./simulate-failure";
export { payOffDebts, type PayOffDebtsError, type PersonalDebt } from "./pay-off-debts";
export {
  buildSettlementPoints,
  calculateClaimBalance,
  calculateStagePayouts,
  type ClaimBalance,
  type ClaimPayment,
  type ClaimWriteDown,
  type PayoutStage,
  type StageClaimant,
} from "./claims";
export {
  buildOwnScheme,
  evaluateOwnCoverage,
  type OwnCoverage,
  type OwnCoverageResult,
  type OwnCoverageTerms,
  type OwnCoveredPart,
  type UncoveredPart,
} from "./own-coverage";
export {
  calculateUnitHolding,
  findPriceOn,
  type DatedPrice,
  type OpeningUnits,
  type UnitEntry,
  type UnitHolding,
  type UnitsNotHeldError,
} from "./unit-holding";
export {
  calculateConvertedFixedIncomeReturns,
  calculateConvertedUnitReturns,
  type RateFinder,
} from "./converted-returns";
export { findPossibleSplit, type PossibleSplit } from "./possible-split";
export { calculateUnitReturns, type UnitIncome, type UnitReturns } from "./unit-returns";
export {
  calculateGain,
  combineMoneyHistories,
  compareWithIndex,
  convertMoneyHistory,
  createFixedIncomeMoneyHistory,
  createUnitMoneyHistory,
  takeMoneyHistoryPart,
  type IndexComparison,
  type MoneyHistory,
} from "./money-history";
export {
  calculatePriceRisk,
  calculateSharpeRatio,
  createGrowthSeries,
  type GrowthPoint,
  type PriceRisk,
} from "./price-risk";
export {
  planScheduledMoney,
  projectNetWorth,
  type Projection,
  type ProjectionAssumptions,
  type ProjectionPoint,
  type ProjectionSources,
  type ScheduledHolding,
  type ScheduledMonth,
} from "./projection";
export { simulateRollovers, type RolloverSimulation, type RolloverSources } from "./rollover-simulation";
export { calculateGoalProgress, type GoalProgress } from "./goal-progress";
export { calculateRetirementTarget, planRetirement, type RetirementPlan } from "./retirement";
export {
  planRetirementYears,
  simulateRetirement,
  type RetirementAssumptions,
  type RetirementSimulation,
  type SimulatedYear,
} from "./retirement-simulation";
export {
  calculateContributionRoom,
  type AgeExtra,
  type ContributionLimit,
  type ContributionRoom,
} from "./contribution-limit";
