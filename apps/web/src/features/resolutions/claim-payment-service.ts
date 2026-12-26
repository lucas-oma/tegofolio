// SPDX-License-Identifier: AGPL-3.0-only
import {
  buildSettlementPoints,
  calculateClaimBalance,
  createMoney,
  err,
  isZeroMoney,
  ok,
  parseIsoDate,
  roundMoney,
  subtractMoney,
  sumMoney,
  type ClaimBalance,
  type IsoDate,
  type Money,
  type Result,
  type SettlementPoint,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { groupBy } from "../../server/group-by";
import { type TenantContext } from "../../server/tenant-context";
import { type BalanceRepository, type PositionWithBalance } from "../balances/balance-repository";
import {
  type ResolutionRepository,
  type StoppedPosition,
  type StoppedPositions,
} from "./resolution-repository";
import { type RecordClaimPaymentInput, type SetExpectedRecoveryInput } from "./resolution-schemas";
import {
  type ClaimLedger,
  type SettledClaims,
  type Settlement,
  type SettlementRepository,
} from "./settlement-repository";

type ClaimPaymentDependencies = {
  readonly settlements: SettlementRepository;
  /** Today's business date: nothing can be dated later. */
  readonly asOf: IsoDate;
};

/** Balance-tracked products where a payment can arrive. */
const PAYMENT_PRODUCT_TYPES: readonly string[] = [
  "savings_account",
  "checking_account",
  "cooperative_deposit",
  "cash",
];

/** The household's products where a payment in `currency` can arrive: open, and not at a failed institution. */
export function listPaymentProducts(
  positions: readonly PositionWithBalance[],
  stopped: StoppedPositions,
  currency: string,
): readonly PositionWithBalance[] {
  return positions.filter(
    ({ positionId, instrument }) =>
      PAYMENT_PRODUCT_TYPES.includes(instrument.instrumentType) &&
      instrument.valuationMode !== "accrual" &&
      instrument.currency === currency &&
      !stopped.has(positionId),
  );
}

/** What's left of one person's claims. */
export function getClaimBalance(share: SettledClaims): ClaimBalance {
  const balance = calculateClaimBalance({
    insured: share.insured,
    claim: share.claim,
    payments: share.payments,
    writeDown: share.writeDowns.find(({ reversedOn }) => reversedOn === undefined)?.amount,
  });
  if (!balance.ok) throw new Error("More was recorded as received than the claims");
  return balance.value;
}

/** Totals of a settlement per currency, across its people. */
export type SettlementTotals = {
  readonly insuredLeft: readonly Money[];
  readonly received: readonly Money[];
  readonly netted: readonly Money[];
  readonly claimLeft: readonly Money[];
  /** What counts in net worth of the uncovered part; `undefined` while nobody gave an estimate. */
  readonly expected: readonly Money[] | undefined;
};

export function sumSettlement(settlement: Settlement): SettlementTotals {
  const balances = settlement.shares.map((share) => ({ ...getClaimBalance(share), netted: share.netted }));
  const sum = (amounts: readonly Money[]): readonly Money[] =>
    [...groupBy(amounts, ({ currency }) => currency)]
      .map(([currency, group]) => sumMoney(group, currency))
      .filter((amount) => !isZeroMoney(amount));
  const expected = balances.flatMap((balance) => (balance.expected === undefined ? [] : [balance.expected]));
  return {
    insuredLeft: sum(balances.map(({ insuredLeft }) => insuredLeft)),
    received: sum(balances.map(({ received }) => received)),
    netted: sum(balances.map(({ netted }) => netted)),
    claimLeft: sum(balances.map(({ claimLeft }) => claimLeft)),
    expected: expected.length === 0 ? undefined : sum(expected),
  };
}

/**
 * Records money received for a person's claims (ADR-0028 §5): from the insurance, or recovered in the
 * liquidation. If they say which product it arrived in, its balance goes up, so net worth stays right.
 */
export async function recordClaimPayment(
  context: TenantContext,
  input: RecordClaimPaymentInput,
  dependencies: ClaimPaymentDependencies & {
    readonly balances: BalanceRepository;
    readonly resolutions: ResolutionRepository;
  },
): Promise<Result<void, AppError>> {
  const { tenantId, userId } = context;
  const { settlements, balances, resolutions, asOf } = dependencies;
  const receivedOn = parseIsoDate(input.receivedOn);
  const amount = roundMoney(createMoney(input.amount, input.currency));
  if (!receivedOn.ok || isZeroMoney(amount)) return err({ code: "invalid_request" });
  if (receivedOn.value > asOf) return err({ code: "receipt_in_future" });
  let product: PositionWithBalance | undefined;
  if (input.depositToPositionId !== undefined) {
    product = listPaymentProducts(
      await balances.listPositionsWithLatestBalance(tenantId),
      await resolutions.listStoppedPositions(tenantId, asOf),
      input.currency,
    ).find(({ positionId }) => positionId === input.depositToPositionId);
    if (product === undefined) return err({ code: "position_not_found" });
  }
  return settlements.changeClaims(
    tenantId,
    { settlementId: input.settlementId, changedBy: userId },
    async (settlement, ledger): Promise<Result<void, AppError>> => {
      const share = findShare(settlement, input);
      if (settlement === undefined || share === undefined) return err({ code: "not_found" });
      if (receivedOn.value < settlement.resolutionDate) return err({ code: "payment_before_failure" });
      // An insurance payment goes to the uncovered claim when nothing was thought to be insured.
      const position =
        input.kind === "insurance_payout"
          ? (share.insuredPosition ?? share.uncoveredPosition)
          : share.uncoveredPosition;
      const payment = { kind: input.kind, date: receivedOn.value, amount };
      const after = calculateClaimBalance({
        insured: share.insured,
        claim: share.claim,
        payments: [...share.payments, payment],
        writeDown: undefined,
      });
      if (position === undefined || !after.ok) return err({ code: "payment_exceeds_claims" });
      const activityId = await ledger.addEntry(position, { ...payment, type: input.kind });
      if (product !== undefined) {
        const { positionId, accountId } = product;
        await ledger.depositPayment(activityId, { positionId, accountId }, payment);
      }
      const recorded = { ...payment, activityId, depositedIn: undefined };
      await saveClaimBalances(
        { ...share, payments: [...share.payments, recorded] },
        ledger,
        receivedOn.value,
      );
      return ok(undefined);
    },
  );
}

/** Undoes a payment, and takes it back out of the product it arrived in. The ledger keeps both entries. */
export async function undoClaimPayment(
  context: TenantContext,
  input: { readonly settlementId: string; readonly activityId: string },
  { settlements, asOf }: ClaimPaymentDependencies,
): Promise<Result<void, AppError>> {
  return settlements.changeClaims(
    context.tenantId,
    { settlementId: input.settlementId, changedBy: context.userId },
    async (settlement, ledger): Promise<Result<void, AppError>> => {
      const isUndone = ({ activityId }: { readonly activityId: string }) => activityId === input.activityId;
      const share = settlement?.shares.find(({ payments }) => payments.some(isUndone));
      if (share === undefined) return err({ code: "payment_not_found" });
      await ledger.undoDeposit(input.activityId, asOf);
      await ledger.reverseEntry(input.activityId, asOf);
      const payments = share.payments.filter((payment) => !isUndone(payment));
      await saveClaimBalances({ ...share, payments }, ledger, asOf);
      return ok(undefined);
    },
  );
}

/**
 * Sets how much a person expects to recover of their uncovered claim, which is what it counts for in net
 * worth. The rest is a loss (`write_down`); a new estimate reverses the previous one. `null` removes it.
 */
export async function setExpectedRecovery(
  context: TenantContext,
  input: SetExpectedRecoveryInput,
  { settlements, asOf }: ClaimPaymentDependencies,
): Promise<Result<void, AppError>> {
  return settlements.changeClaims(
    context.tenantId,
    { settlementId: input.settlementId, changedBy: context.userId },
    async (settlement, ledger): Promise<Result<void, AppError>> => {
      const share = findShare(settlement, input);
      if (share?.uncoveredPosition === undefined) return err({ code: "not_found" });
      const { claimLeft } = getClaimBalance(share);
      const expected =
        input.expected === null ? undefined : roundMoney(createMoney(input.expected, input.currency));
      if (expected?.amount.greaterThan(claimLeft.amount) === true) {
        return err({ code: "expected_exceeds_claim" });
      }
      const current = share.writeDowns.find(({ reversedOn }) => reversedOn === undefined);
      if (current !== undefined) await ledger.reverseEntry(current.activityId, asOf);
      const writeDowns = share.writeDowns.filter((entry) => entry !== current);
      if (expected !== undefined) {
        const amount = subtractMoney(claimLeft, expected);
        const activityId = await ledger.addEntry(share.uncoveredPosition, {
          type: "write_down",
          date: asOf,
          amount,
        });
        writeDowns.push({ activityId, date: asOf, amount, reversedOn: undefined });
      }
      await saveClaimBalances({ ...share, writeDowns }, ledger, asOf);
      return ok(undefined);
    },
  );
}

/** A deposit that stopped at a failure and, once settled, what happened to its money since. */
export type StoppedDeposit = StoppedPosition & { readonly points?: readonly SettlementPoint[] };

/**
 * The positions that stopped at a failure, with what their returns need: each settled deposit follows, in
 * proportion, what the household was paid or lost there.
 */
export async function listStoppedDeposits(
  context: TenantContext,
  dependencies: ClaimPaymentDependencies & { readonly resolutions: ResolutionRepository },
): Promise<ReadonlyMap<string, StoppedDeposit>> {
  const { settlements, resolutions, asOf } = dependencies;
  const stopped = await resolutions.listStoppedPositions(context.tenantId, asOf);
  if (![...stopped.values()].some(({ isSettled }) => isSettled)) return stopped;
  const pointsByPosition = new Map(
    (await settlements.listSettlements(context.tenantId)).flatMap((settlement) => {
      const points = getSettlementPoints(settlement);
      return settlement.closed.map(({ positionId }) => [positionId, points] as const);
    }),
  );
  return new Map(
    [...stopped].map(([positionId, position]) => {
      const points = pointsByPosition.get(positionId);
      return [positionId, points === undefined ? position : { ...position, points }] as const;
    }),
  );
}

/** Across the household's people, in the currency the insurance pays in (or the only one there is). */
function getSettlementPoints({ shares, resolutionDate }: Settlement): readonly SettlementPoint[] {
  const main =
    shares.find(({ insured, netted }) => !isZeroMoney(insured) || !isZeroMoney(netted)) ?? shares[0];
  if (main === undefined) return [];
  const { currency } = main;
  const own = shares.filter((share) => share.currency === currency);
  const sum = (bucket: "insured" | "netted" | "claim"): Money =>
    sumMoney(
      own.map((share) => share[bucket]),
      currency,
    );
  return buildSettlementPoints({
    resolutionDate,
    insured: sum("insured"),
    netted: sum("netted"),
    claim: sum("claim"),
    payments: own.flatMap(({ payments }) => payments),
    writeDowns: own.flatMap(({ writeDowns }) => writeDowns),
  });
}

const findShare = (
  settlement: Settlement | undefined,
  input: { readonly householdMemberId: string; readonly currency: string },
): SettledClaims | undefined =>
  settlement?.shares.find(
    ({ householdMemberId, currency }) =>
      householdMemberId === input.householdMemberId && currency === input.currency,
  );

/** Saves what each claim is worth now: the uncovered one counts for what's expected, or nothing. */
async function saveClaimBalances(share: SettledClaims, ledger: ClaimLedger, asOf: IsoDate): Promise<void> {
  const { insuredLeft, expected } = getClaimBalance(share);
  if (share.insuredPosition !== undefined) {
    await ledger.setClaimBalance(share.insuredPosition.positionId, insuredLeft, asOf);
  }
  if (share.uncoveredPosition !== undefined) {
    const worth = expected ?? createMoney("0", share.currency);
    await ledger.setClaimBalance(share.uncoveredPosition.positionId, worth, asOf);
  }
}
