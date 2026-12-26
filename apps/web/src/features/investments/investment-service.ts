// SPDX-License-Identifier: AGPL-3.0-only
import {
  calculateUnitHolding,
  calculateUnitReturns,
  createMoney,
  Decimal,
  err,
  ok,
  parseIsoDate,
  type DatedPrice,
  type IsoDate,
  type Result,
  type UnitEntry,
  type UnitReturns,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository } from "../accounts/account-repository";
import { resolveProductAlias } from "../products/resolve-product-alias";
import {
  type Investment,
  type InvestmentLedger,
  type InvestmentRepository,
  type NewInvestmentEntry,
} from "./investment-repository";
import {
  type AddInvestmentInput,
  type RecordInvestmentEntryInput,
  type SetPriceInput,
  type SetUnitsInput,
  type UndoInvestmentEntryInput,
} from "./investment-schemas";
import {
  END_OF_TIME,
  findLatestPrice,
  isUnitEntry,
  type RecordedEntry,
  type UnitHistory,
} from "./unit-history";

/** An investment with what it's worth and what it has earned. */
export type InvestmentSummary = Investment & {
  readonly returns: UnitReturns;
  readonly latestPrice: DatedPrice | undefined;
};

type Dependencies = {
  readonly investments: InvestmentRepository;
  /** Today's business date: nothing can be dated later. */
  readonly asOf: IsoDate;
};

/** A date that isn't later than today. */
function parsePastDate(value: string, asOf: IsoDate): Result<IsoDate, AppError> {
  const date = parseIsoDate(value);
  if (!date.ok) return err({ code: "invalid_request" });
  return date.value > asOf ? err({ code: "date_in_future" }) : ok(date.value);
}

/** Adds a share, fund or coin to an account, from the units held on a date. */
export async function addInvestment(
  context: TenantContext,
  input: AddInvestmentInput,
  dependencies: Dependencies & { readonly accounts: AccountRepository },
): Promise<Result<{ readonly positionId: string }, AppError>> {
  const account = await dependencies.accounts.findAccount(context.tenantId, input.accountId);
  if (account === undefined) return err({ code: "account_not_found" });
  const alias = resolveProductAlias(input, account);
  if (!alias.ok) return alias;
  const date = parsePastDate(input.date, dependencies.asOf);
  if (!date.ok) return date;
  const positionId = await dependencies.investments.addInvestment(context.tenantId, {
    accountId: account.id,
    instrumentType: input.instrumentType,
    alias: alias.value,
    name: input.name,
    symbol: input.symbol ?? null,
    currency: input.currency,
    date: date.value,
    quantity: input.quantity,
    cost: input.cost ?? null,
    price: input.price === undefined ? null : { date: dependencies.asOf, amount: input.price },
  });
  return ok({ positionId });
}

/** An investment with its value and gains today. */
export async function getInvestment(
  context: TenantContext,
  positionId: string,
  { investments, asOf }: Dependencies,
): Promise<Result<InvestmentSummary, AppError>> {
  const investment = await investments.findInvestment(context.tenantId, positionId);
  if (investment === undefined) return err({ code: "position_not_found" });
  const { currency, opening, entries, hasEarlierUnits } = investment.history;
  const latestPrice = findLatestPrice(investment.history);
  const returns = calculateUnitReturns({
    currency,
    opening:
      opening === undefined ? undefined : { ...opening, date: hasEarlierUnits ? undefined : opening.date },
    entries: entries.filter(isUnitEntry),
    income: entries.flatMap((entry) => (isUnitEntry(entry) ? [] : [entry])),
    price: latestPrice?.price,
    asOf,
  });
  if (!returns.ok) return returns;
  return ok({ ...investment, returns: returns.value, latestPrice });
}

/** Whether every sale still had enough units on its date. */
function checkUnits(history: UnitHistory, entries: readonly UnitEntry[]): Result<void, AppError> {
  const holding = calculateUnitHolding({
    currency: history.currency,
    opening: history.opening,
    entries,
    asOf: END_OF_TIME,
  });
  return holding.ok ? ok(undefined) : holding;
}

function toUnitEntry(input: RecordInvestmentEntryInput, date: IsoDate, history: UnitHistory): UnitEntry[] {
  switch (input.type) {
    case "buy":
    case "sell":
      return [
        {
          type: input.type,
          date,
          quantity: new Decimal(input.quantity),
          amount: createMoney(input.amount, history.currency),
          fee: input.fee === undefined ? undefined : createMoney(input.fee, history.currency),
        },
      ];
    case "split":
      return [{ type: "split", date, ratio: new Decimal(input.ratio) }];
    case "dividend":
    case "fee":
      return [];
  }
}

function toLedgerEntry(input: RecordInvestmentEntryInput, date: IsoDate): NewInvestmentEntry {
  switch (input.type) {
    case "buy":
    case "sell":
      return {
        type: input.type,
        date,
        quantity: input.quantity,
        amount: input.amount,
        fee: input.fee ?? null,
      };
    case "split":
      return { type: "split", date, quantity: input.ratio, amount: "0", fee: null };
    case "dividend":
    case "fee":
      return { type: input.type, date, quantity: null, amount: input.amount, fee: null };
  }
}

async function changeInvestment(
  context: TenantContext,
  positionId: string,
  investments: InvestmentRepository,
  change: (investment: Investment, ledger: InvestmentLedger) => Promise<Result<void, AppError>>,
): Promise<Result<void, AppError>> {
  const outcome = await investments.changeInvestment(context.tenantId, positionId, change);
  return outcome ?? err({ code: "position_not_found" });
}

/** Records a purchase, a sale, a split, a dividend or a fee. */
export async function recordInvestmentEntry(
  context: TenantContext,
  input: RecordInvestmentEntryInput,
  { investments, asOf }: Dependencies,
): Promise<Result<void, AppError>> {
  const date = parsePastDate(input.date, asOf);
  if (!date.ok) return date;
  return changeInvestment(context, input.positionId, investments, async ({ history }, ledger) => {
    if (history.opening !== undefined && date.value < history.opening.date) {
      return err({ code: "entry_before_start", details: { date: history.opening.date } });
    }
    const added = toUnitEntry(input, date.value, history);
    const checked = checkUnits(history, [...history.entries.filter(isUnitEntry), ...added]);
    if (!checked.ok) return checked;
    await ledger.addEntry(toLedgerEntry(input, date.value), context.userId);
    return ok(undefined);
  });
}

/** Undoes something recorded, unless a later sale needs its units. */
export async function undoInvestmentEntry(
  context: TenantContext,
  input: UndoInvestmentEntryInput,
  { investments, asOf }: Dependencies,
): Promise<Result<void, AppError>> {
  return changeInvestment(context, input.positionId, investments, async ({ history }, ledger) => {
    const isKept = ({ activityId }: RecordedEntry) => activityId !== input.activityId;
    if (history.entries.every(isKept)) return err({ code: "not_found" });
    const checked = checkUnits(history, history.entries.filter(isKept).filter(isUnitEntry));
    if (!checked.ok) return err({ ...checked.error, code: "units_sold_later" });
    await ledger.undoEntry(input.activityId, { reversedOn: asOf, createdBy: context.userId });
    return ok(undefined);
  });
}

/** Says how many units there are. Only while no purchase, sale or anything else is recorded. */
export async function setUnits(
  context: TenantContext,
  input: SetUnitsInput,
  { investments, asOf }: Dependencies,
): Promise<Result<void, AppError>> {
  const date = parsePastDate(input.date, asOf);
  if (!date.ok) return date;
  return changeInvestment(context, input.positionId, investments, async ({ history }, ledger) => {
    if (history.entries.length > 0) return err({ code: "investment_has_entries" });
    if (history.opening !== undefined && date.value < history.opening.date) {
      return err({ code: "entry_before_start", details: { date: history.opening.date } });
    }
    await ledger.setUnits({ date: date.value, quantity: input.quantity, cost: input.cost ?? null });
    return ok(undefined);
  });
}

/** Records what one unit was worth on a date. */
export async function setPrice(
  context: TenantContext,
  input: SetPriceInput,
  { investments, asOf }: Dependencies,
): Promise<Result<void, AppError>> {
  const date = parsePastDate(input.date, asOf);
  if (!date.ok) return date;
  return changeInvestment(context, input.positionId, investments, async (_investment, ledger) => {
    await ledger.setPrice({ date: date.value, amount: input.price });
    return ok(undefined);
  });
}
