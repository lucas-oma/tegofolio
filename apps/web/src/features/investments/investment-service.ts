// SPDX-License-Identifier: AGPL-3.0-only
import {
  addDays,
  calculateConvertedUnitReturns,
  calculateUnitHolding,
  calculateUnitReturns,
  createMoney,
  Decimal,
  err,
  findPossibleSplit,
  ok,
  parseIsoDate,
  type CurrencyCode,
  type DatedPrice,
  type IsoDate,
  type PossibleSplit,
  type Result,
  type UnitEntry,
  type UnitReturns,
} from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type AccountRepository, type AccountSummary } from "../accounts/account-repository";
import { type BalanceRepository } from "../balances/balance-repository";
import { type FxRateRepository } from "../fx/fx-rate-repository";
import { loadRateFinder } from "../fx/load-rate-finder";
import { resolveProductAlias } from "../products/resolve-product-alias";
import { listPaymentProducts } from "../resolutions/claim-payment-service";
import { type ResolutionRepository } from "../resolutions/resolution-repository";
import {
  type Investment,
  type InvestmentLedger,
  type InvestmentRepository,
  type NewInvestment,
  type NewInvestmentEntry,
  type StoredInvestmentEntry,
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
  /** A recent jump in its automatic prices that may be a split nobody recorded. */
  readonly possibleSplit: PossibleSplit | undefined;
  /** The product each entry's money came from or went to, by the entry's id. */
  readonly moneyProducts: ReadonlyMap<string, string>;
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

/** Checks a share, fund or coin before adding it: its account, its product and its date. */
export function prepareInvestment(
  input: AddInvestmentInput,
  account: AccountSummary | undefined,
  asOf: IsoDate,
): Result<NewInvestment, AppError> {
  if (account === undefined) return err({ code: "account_not_found" });
  const alias = resolveProductAlias(input, account);
  if (!alias.ok) return alias;
  const date = parsePastDate(input.date, asOf);
  if (!date.ok) return date;
  return ok({
    accountId: account.id,
    instrumentType: input.instrumentType,
    alias: alias.value,
    name: input.name,
    symbol: input.symbol ?? null,
    currency: input.currency,
    date: date.value,
    quantity: input.quantity,
    cost: input.cost ?? null,
    price: input.price === undefined ? null : { date: asOf, amount: input.price },
  });
}

/** Adds a share, fund or coin to an account, from the units held on a date. */
export async function addInvestment(
  context: TenantContext,
  input: AddInvestmentInput,
  dependencies: Dependencies & { readonly accounts: AccountRepository },
): Promise<Result<{ readonly positionId: string }, AppError>> {
  const account = await dependencies.accounts.findAccount(context.tenantId, input.accountId);
  const prepared = prepareInvestment(input, account, dependencies.asOf);
  if (!prepared.ok) return prepared;
  const positionId = await dependencies.investments.addInvestment(context.tenantId, prepared.value);
  return ok({ positionId });
}

/** An investment's history, as the core calculations take it. */
export function toReturnsInput(
  history: UnitHistory,
  asOf: IsoDate,
): Parameters<typeof calculateUnitReturns>[0] {
  const { currency, opening, entries, hasEarlierUnits } = history;
  return {
    currency,
    opening:
      opening === undefined ? undefined : { ...opening, date: hasEarlierUnits ? undefined : opening.date },
    entries: entries.filter(isUnitEntry),
    income: entries.flatMap((entry) => (isUnitEntry(entry) ? [] : [entry])),
    price: findLatestPrice(history)?.price,
    asOf,
  };
}

/** Gains in the household's currency; without `returns`, an exchange rate is missing. */
export type ConvertedUnitReturns = {
  readonly currency: CurrencyCode;
  readonly returns: UnitReturns | undefined;
};

/**
 * An investment's gains in the household's currency, exchange-rate effect included (ADR-0037 §4).
 * `undefined` when it's in that currency already.
 */
export async function calculateInvestmentReturnsInBaseCurrency(
  context: TenantContext,
  { history }: Pick<Investment, "history">,
  dependencies: {
    readonly fxRates: FxRateRepository;
    readonly baseCurrency: CurrencyCode;
    readonly asOf: IsoDate;
  },
): Promise<ConvertedUnitReturns | undefined> {
  const { fxRates, baseCurrency, asOf } = dependencies;
  if (history.currency === baseCurrency) return undefined;
  const input = toReturnsInput(history, asOf);
  const [from = asOf] = [
    ...(history.opening === undefined ? [] : [history.opening.date]),
    ...history.entries.map(({ date }) => date),
  ].sort();
  const rateOn = await loadRateFinder(fxRates, context.tenantId, {
    to: baseCurrency,
    currencies: [history.currency],
    from,
    until: asOf,
  });
  const converted = calculateConvertedUnitReturns({ ...input, to: baseCurrency, rateOn });
  return { currency: baseCurrency, returns: converted.ok ? converted.value : undefined };
}

/** An investment with its value and gains today. */
export async function getInvestment(
  context: TenantContext,
  positionId: string,
  { investments, asOf }: Dependencies,
): Promise<Result<InvestmentSummary, AppError>> {
  const investment = await investments.findInvestment(context.tenantId, positionId);
  if (investment === undefined) return err({ code: "position_not_found" });
  const { entries } = investment.history;
  const latestPrice = findLatestPrice(investment.history);
  const returns = calculateUnitReturns(toReturnsInput(investment.history, asOf));
  if (!returns.ok) return returns;
  const moneyProducts = await investments.listMoneyProducts(
    context.tenantId,
    entries.map(({ activityId }) => activityId),
  );
  const possibleSplit = findUnrecordedSplit(investment, asOf);
  return ok({ ...investment, returns: returns.value, latestPrice, possibleSplit, moneyProducts });
}

/** After this many days it stops asking: the jump was the price moving by itself. */
const SPLIT_QUESTION_DAYS = 30;

function findUnrecordedSplit(investment: Investment, asOf: IsoDate): PossibleSplit | undefined {
  const { opening, entries, prices } = investment.history;
  // Coins don't split, and their price can move that much.
  if (investment.instrumentType === "crypto" || opening === undefined) return undefined;
  const oldest = addDays(asOf, -SPLIT_QUESTION_DAYS);
  return findPossibleSplit({
    prices,
    splitDates: entries.flatMap(({ type, date }) => (type === "split" ? [date] : [])),
    since: opening.date > oldest ? opening.date : oldest,
    asOf,
  });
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

/** What the ledger keeps of an entry. For a split, `quantity` is its ratio and `amount` is zero. */
function toLedgerAmounts(
  input: RecordInvestmentEntryInput,
): Pick<NewInvestmentEntry, "quantity" | "amount" | "fee"> {
  switch (input.type) {
    case "buy":
    case "sell":
      return { quantity: input.quantity, amount: input.amount, fee: input.fee ?? null };
    case "split":
      return { quantity: input.ratio, amount: "0", fee: null };
    case "dividend":
    case "fee":
      return { quantity: null, amount: input.amount, fee: null };
  }
}

/** What an entry adds to the product its money goes to; negative when the money comes from it. */
function calculateMoneyChange(input: RecordInvestmentEntryInput): Decimal {
  switch (input.type) {
    case "buy":
      return new Decimal(input.amount).plus(input.fee ?? "0").negated();
    case "sell":
      return new Decimal(input.amount).minus(input.fee ?? "0");
    case "dividend":
      return new Decimal(input.amount);
    case "fee":
      return new Decimal(input.amount).negated();
    case "split":
      return new Decimal(0);
  }
}

const isSameDecimal = (a: string | null, b: string | null): boolean =>
  a === null || b === null ? a === b : new Decimal(a).equals(b);

/** Whether an entry already recorded is what's being asked for. */
function isSameEntry(stored: StoredInvestmentEntry, input: RecordInvestmentEntryInput): boolean {
  const { quantity, amount, fee } = toLedgerAmounts(input);
  const moneyPositionId =
    input.type === "split" || calculateMoneyChange(input).isZero() ? undefined : input.moneyPositionId;
  return (
    stored.positionId === input.positionId &&
    stored.type === input.type &&
    stored.date === input.date &&
    isSameDecimal(stored.quantity, quantity) &&
    isSameDecimal(stored.amount, amount) &&
    isSameDecimal(stored.fee, fee) &&
    stored.moneyPositionId === (moneyPositionId ?? null)
  );
}

async function changeInvestment<T>(
  context: TenantContext,
  positionId: string,
  investments: InvestmentRepository,
  change: (investment: Investment, ledger: InvestmentLedger) => Promise<Result<T, AppError>>,
): Promise<Result<T, AppError>> {
  const outcome = await investments.changeInvestment(context.tenantId, positionId, change);
  return outcome ?? err({ code: "position_not_found" });
}

/** Checks an entry against what's recorded: its date, and that every sale still has enough units. */
export function checkInvestmentEntry(
  input: RecordInvestmentEntryInput,
  history: UnitHistory,
  asOf: IsoDate,
): Result<{ readonly date: IsoDate; readonly unitEntries: readonly UnitEntry[] }, AppError> {
  const date = parsePastDate(input.date, asOf);
  if (!date.ok) return date;
  if (history.opening !== undefined && date.value < history.opening.date) {
    return err({ code: "entry_before_start", details: { date: history.opening.date } });
  }
  const unitEntries = toUnitEntry(input, date.value, history);
  const checked = checkUnits(history, [...history.entries.filter(isUnitEntry), ...unitEntries]);
  return checked.ok ? ok({ date: date.value, unitEntries }) : checked;
}

/** The ledger entry; `isRepeated` when the same request had recorded it already. */
export type RecordedInvestmentEntry = { readonly activityId: string; readonly isRepeated: boolean };

/**
 * Records a purchase, a sale, a split, a dividend or a fee. Only if the person says which product the money
 * came from or went to, that product's balance changes too.
 *
 * With an `idempotencyKey`, the same entry sent again records nothing and answers with the first one.
 */
export async function recordInvestmentEntry(
  context: TenantContext,
  input: RecordInvestmentEntryInput,
  dependencies: Dependencies & {
    readonly balances: BalanceRepository;
    readonly resolutions: ResolutionRepository;
    readonly idempotencyKey?: string;
  },
): Promise<Result<RecordedInvestmentEntry, AppError>> {
  const { investments, asOf, idempotencyKey } = dependencies;
  const moneyPositionId = input.type === "split" ? undefined : input.moneyPositionId;
  const products =
    moneyPositionId === undefined
      ? []
      : await dependencies.balances.listPositionsWithLatestBalance(context.tenantId);
  const stopped = await dependencies.resolutions.listStoppedPositions(context.tenantId, asOf);
  return changeInvestment<RecordedInvestmentEntry>(
    context,
    input.positionId,
    investments,
    async ({ history }, ledger) => {
      // Before any other check: a sale sent twice may not have enough units left for the second.
      const stored = idempotencyKey === undefined ? undefined : await ledger.findEntryByKey(idempotencyKey);
      if (stored !== undefined) {
        return isSameEntry(stored, input)
          ? ok({ activityId: stored.activityId, isRepeated: true })
          : err({ code: "idempotency_key_reused" });
      }
      const checked = checkInvestmentEntry(input, history, asOf);
      if (!checked.ok) return checked;
      const product = listPaymentProducts(products, stopped, history.currency).find(
        ({ positionId }) => positionId === moneyPositionId,
      );
      if (moneyPositionId !== undefined && product === undefined) return err({ code: "position_not_found" });
      const change = calculateMoneyChange(input);
      const money =
        product === undefined || change.isZero()
          ? undefined
          : ({
              type: change.isNegative() ? "withdrawal" : "deposit",
              product: { positionId: product.positionId, accountId: product.accountId },
              amount: createMoney(change.abs().toFixed(), history.currency),
            } as const);
      const activityId = await ledger.addEntry(
        { type: input.type, date: checked.value.date, ...toLedgerAmounts(input) },
        context.userId,
        {
          money,
          idempotencyKey,
        },
      );
      return activityId === undefined
        ? err({ code: "not_enough_money" })
        : ok({ activityId, isRepeated: false });
    },
  );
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
    const reversal = { reversedOn: asOf, createdBy: context.userId };
    const isUndone = await ledger.undoEntry(input.activityId, reversal);
    return isUndone ? ok(undefined) : err({ code: "money_already_spent" });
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
