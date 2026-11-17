// SPDX-License-Identifier: AGPL-3.0-only
import { err, ok, parseCurrencyCode, parseIsoDate, type Result } from "@tego/core";

import { type AppError } from "../../server/domain-error-mapping";
import { type TenantContext } from "../../server/tenant-context";
import { type FxRateRepository } from "./fx-rate-repository";
import { type SetManualRateInput } from "./fx-schemas";

/** Sets a manual exchange rate for the household (private to it). */
export async function setManualRate(
  context: TenantContext,
  input: SetManualRateInput,
  fxRates: FxRateRepository,
): Promise<Result<void, AppError>> {
  const base = parseCurrencyCode(input.base);
  const quote = parseCurrencyCode(input.quote);
  const rateDate = parseIsoDate(input.rateDate);
  if (!base.ok || !quote.ok || !rateDate.ok) return err({ code: "invalid_request" });
  await fxRates.setManualRate(context.tenantId, {
    base: base.value,
    quote: quote.value,
    rateDate: rateDate.value,
    rate: input.rate,
  });
  return ok(undefined);
}
