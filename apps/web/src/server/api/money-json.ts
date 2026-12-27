// SPDX-License-Identifier: AGPL-3.0-only
import { type Money } from "@tego/core";
import { z } from "zod";

/** Money in the public API. */
export const moneySchema = z.object({
  amount: z.string().describe("Decimal string, never a float"),
  currency: z.string().length(3),
});

export const toMoneyJson = ({ amount, currency }: Money) => ({ amount: amount.toFixed(), currency });
