// SPDX-License-Identifier: AGPL-3.0-only
import { z } from "zod";

/** Decimal written as text, already normalized from the user's locale. */
const decimalText = z
  .string()
  .trim()
  .regex(/^\d+(\.\d+)?$/);

/** Input to record money received against an expected payment. */
export const recordReceiptInputSchema = z.object({
  cashflowId: z.uuid(),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: decimalText,
  /** Tax withheld at source, which counts toward the expected amount. */
  taxWithheld: decimalText.optional(),
});
export type RecordReceiptInput = z.infer<typeof recordReceiptInputSchema>;
