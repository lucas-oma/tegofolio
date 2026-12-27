// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseIsoDate, type IsoDate, type Result } from "@tego/core";
import { type Database } from "@tego/db";
import { z } from "zod";

import { type ApiWriterContext } from "../../server/api/resolve-api-context";
import { recordAuditEvent } from "../../server/audit/audit-repository";
import { type AppError } from "../../server/domain-error-mapping";
import { createBalanceRepository } from "../balances/balance-repository";
import { recordBalance } from "../balances/balance-service";
import { createInvestmentRepository } from "../investments/investment-repository";
import { recordInvestmentEntryInputSchema } from "../investments/investment-schemas";
import { recordInvestmentEntry, setPrice } from "../investments/investment-service";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import {
  idempotencyKeySchema,
  postActivityBodySchema,
  putBalanceBodySchema,
  putPriceBodySchema,
} from "./api-write-schemas";

/** What the API writes with: the database, already in a transaction, and today's business date. */
type Dependencies = { readonly db: Database; readonly asOf: IsoDate };

type DatedWrite = { readonly positionId: string; readonly date: IsoDate };

/** Keeps keys that programs choose apart from the ones Tego writes itself. */
const toStoredKey = (key: string): string => `api:${key}`;

const invalid = (issues: readonly string[]) => err({ code: "invalid_request", details: { issues } } as const);

function parseWith<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): Result<z.output<Schema>, AppError> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return ok(parsed.data);
  return invalid(
    parsed.error.issues.flatMap((issue) =>
      issue.code === "unrecognized_keys"
        ? issue.keys.map((key) => [...issue.path, key].join("."))
        : [issue.path.join(".") || "body"],
    ),
  );
}

function parseTarget(
  target: { readonly positionId: string; readonly date: string },
  asOf: IsoDate,
): Result<DatedWrite, AppError> {
  const date = parseIsoDate(target.date);
  if (!date.ok) return invalid(["date"]);
  if (!z.uuid().safeParse(target.positionId).success) return err({ code: "position_not_found" });
  return date.value > asOf
    ? err({ code: "date_in_future" })
    : ok({ positionId: target.positionId, date: date.value });
}

/** `currency_mismatch` unless every amount is in the product's currency: nothing is converted. */
function checkCurrency(
  currency: string,
  amounts: readonly ({ readonly currency: string } | undefined)[],
): Result<undefined, AppError> {
  return amounts.every((amount) => amount === undefined || amount.currency === currency)
    ? ok(undefined)
    : err({ code: "currency_mismatch", details: { currency } });
}

/** Which key wrote what; ids only, never amounts. */
async function recordApiWrite(
  { tenantId, userId, apiKeyId }: ApiWriterContext,
  event: { readonly action: string; readonly entityType: string; readonly entityId: string },
  db: Database,
): Promise<void> {
  await recordAuditEvent(db, { tenantId, userId, ...event, metadata: { apiKeyId } });
}

/** Records a product's balance on a date; sent again for the same date, it replaces the first. */
export async function putBalance(
  context: ApiWriterContext,
  request: { readonly positionId: string; readonly date: string; readonly body: unknown },
  { db, asOf }: Dependencies,
): Promise<Result<DatedWrite, AppError>> {
  const target = parseTarget(request, asOf);
  if (!target.ok) return target;
  const body = parseWith(putBalanceBodySchema, request.body);
  if (!body.ok) return body;
  const { principal, accruedInterest, overdue } = body.value;
  const { positionId, date } = target.value;

  const balances = createBalanceRepository(db);
  const position = (await balances.listPositionsWithLatestBalance(context.tenantId)).find(
    (candidate) => candidate.positionId === positionId,
  );
  if (position === undefined) return err({ code: "position_not_found" });
  const { currency, valuationMode, instrumentType } = position.instrument;
  // The balance would be stored but never used.
  if (valuationMode === "accrual") return err({ code: "product_valued_from_terms" });
  if (overdue !== undefined && instrumentType !== "liability") return invalid(["overdue"]);
  const checked = checkCurrency(currency, [principal, accruedInterest, overdue]);
  if (!checked.ok) return checked;

  const recorded = await recordBalance(
    context,
    {
      positionId,
      asOfDate: date,
      principalAmount: principal.amount,
      accruedInterestAmount: accruedInterest?.amount,
      overdueAmount: overdue?.amount,
    },
    balances,
  );
  // An investment in units, or a claim: neither has a balance to type.
  if (!recorded.ok) {
    return recorded.error.code === "not_found" ? err({ code: "position_not_found" }) : recorded;
  }
  await recordApiWrite(
    context,
    { action: "api_balance_recorded", entityType: "position", entityId: positionId },
    db,
  );
  return ok({ positionId, date });
}

/** Records what one unit was worth on a date; sent again for the same date, it replaces the first. */
export async function putPrice(
  context: ApiWriterContext,
  request: { readonly positionId: string; readonly date: string; readonly body: unknown },
  { db, asOf }: Dependencies,
): Promise<Result<DatedWrite, AppError>> {
  const target = parseTarget(request, asOf);
  if (!target.ok) return target;
  const body = parseWith(putPriceBodySchema, request.body);
  if (!body.ok) return body;
  const { price } = body.value;
  const { positionId, date } = target.value;

  const investments = createInvestmentRepository(db);
  const investment = await investments.findInvestment(context.tenantId, positionId);
  if (investment === undefined) return err({ code: "position_not_found" });
  const checked = checkCurrency(investment.history.currency, [price]);
  if (!checked.ok) return checked;
  const saved = await setPrice(context, { positionId, date, price: price.amount }, { investments, asOf });
  if (!saved.ok) return saved;
  await recordApiWrite(
    context,
    { action: "api_price_recorded", entityType: "position", entityId: positionId },
    db,
  );
  return ok({ positionId, date });
}

/**
 * Records an investment's purchase, sale, split, dividend or fee. The `Idempotency-Key` is required: a program
 * that doesn't know whether its request arrived can send it again safely.
 */
export async function postActivity(
  context: ApiWriterContext,
  request: {
    readonly positionId: string;
    readonly idempotencyKey: string | null;
    readonly body: unknown;
  },
  { db, asOf }: Dependencies,
): Promise<Result<{ readonly id: string; readonly isRepeated: boolean }, AppError>> {
  const key = idempotencyKeySchema.safeParse(request.idempotencyKey);
  if (!key.success) return invalid(["Idempotency-Key"]);
  const parsed = parseWith(postActivityBodySchema, request.body);
  if (!parsed.ok) return parsed;
  const body = parsed.value;
  const target = parseTarget({ positionId: request.positionId, date: body.date }, asOf);
  if (!target.ok) return target;

  const investments = createInvestmentRepository(db);
  const investment = await investments.findInvestment(context.tenantId, target.value.positionId);
  if (investment === undefined) return err({ code: "position_not_found" });
  const checked = checkCurrency(
    investment.history.currency,
    body.type === "split" ? [] : [body.amount, "fee" in body ? body.fee : undefined],
  );
  if (!checked.ok) return checked;
  // The same input as the app's form, so both pass the same checks.
  const input = parseWith(recordInvestmentEntryInputSchema, {
    ...body,
    positionId: target.value.positionId,
    ...(body.type === "split" ? {} : { amount: body.amount.amount }),
    ...("fee" in body ? { fee: body.fee?.amount } : {}),
  });
  if (!input.ok) return input;

  const recorded = await recordInvestmentEntry(context, input.value, {
    investments,
    asOf,
    balances: createBalanceRepository(db),
    resolutions: createResolutionRepository(db),
    idempotencyKey: toStoredKey(key.data),
  });
  if (!recorded.ok) return recorded;
  const { activityId, isRepeated } = recorded.value;
  if (!isRepeated) {
    await recordApiWrite(
      context,
      { action: "api_activity_recorded", entityType: "activity", entityId: activityId },
      db,
    );
  }
  return ok({ id: activityId, isRepeated });
}
