// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** Non-negative, with the digits the database keeps; always text, never a float. */
const decimal = z.string().regex(/^\d{1,18}(\.\d{1,10})?$/);
const positive = decimal.refine((value) => /[1-9]/.test(value), { error: "must_be_positive" });
const currency = z.string().regex(/^[A-Z]{3}$/);
const money = z.strictObject({ amount: decimal.describe("Decimal string, never a number"), currency });
const positiveMoney = z.strictObject({ amount: positive, currency });

const moneyPositionId = z
  .uuid()
  .optional()
  .describe("The product the money comes from or goes to; its balance changes too");

/** A product's balance on a date. Unknown fields are refused, so a typo is never ignored. */
export const putBalanceBodySchema = z.strictObject({
  principal: money.describe("Without interest. For a debt, what's owed"),
  accruedInterest: money.optional().describe("Earned and not paid yet; if left out, none"),
  overdue: money.optional().describe("Only for a debt: the part past due; if left out, none"),
});

/** What one unit was worth on a date. */
export const putPriceBodySchema = z.strictObject({ price: money });

/** Something that happened to an investment. */
export const postActivityBodySchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.enum(["buy", "sell"]),
    date: z.iso.date(),
    quantity: positive,
    amount: money.describe("Total for all the units, before the fee"),
    fee: money.optional(),
    moneyPositionId,
  }),
  z.strictObject({
    type: z.literal("split"),
    date: z.iso.date(),
    ratio: positive.describe("New units for each old one"),
  }),
  z.strictObject({
    type: z.enum(["dividend", "fee"]),
    date: z.iso.date(),
    amount: positiveMoney,
    moneyPositionId,
  }),
]);

/** The `Idempotency-Key` header: chosen by the program, one per entry. */
export const idempotencyKeySchema = z.string().regex(/^[\x21-\x7e]{1,200}$/);

/** What the endpoints answer. */
export const datedWriteResponseSchema = z.object({ positionId: z.uuid(), date: z.iso.date() });
export const activityWriteResponseSchema = z.object({
  id: z.uuid().describe("The entry's id in /activities"),
  isRepeated: z.boolean().describe("true when this Idempotency-Key had recorded it already"),
});
