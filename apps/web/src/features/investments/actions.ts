// SPDX-License-Identifier: AGPL-3.0-only
"use server";

import { type InstrumentMatch } from "@tego/providers";
import { revalidatePath } from "next/cache";

import { getServerEnv } from "../../env";
import { parseLocalizedDecimal } from "../../i18n/parse-localized-decimal";
import { type ActionResult } from "../../server/action-result";
import { getBusinessDate } from "../../server/business-date";
import { getDatabase } from "../../server/database";
import { getLocaleFromForm } from "../../server/locale-from-form";
import { getRequestTenantContext } from "../../server/request-tenant-context";
import { createAccountRepository } from "../accounts/account-repository";
import { createBalanceRepository } from "../balances/balance-repository";
import { createResolutionRepository } from "../resolutions/resolution-repository";
import { createInvestmentRepository } from "./investment-repository";
import {
  addInvestmentInputSchema,
  followPriceInputSchema,
  recordInvestmentEntryInputSchema,
  searchPriceSourceInputSchema,
  setPriceInputSchema,
  setUnitsInputSchema,
  stopFollowingPriceInputSchema,
  undoInvestmentEntryInputSchema,
} from "./investment-schemas";
import {
  addInvestment,
  recordInvestmentEntry,
  setPrice,
  setUnits,
  undoInvestmentEntry,
} from "./investment-service";
import { createMarketDataProvider } from "./market-data";
import { followPrice, searchPriceSource, stopFollowingPrice } from "./price-source-service";
import { createSourcePriceRepository } from "./source-price-repository";

/** The form's filled-in fields. Those named in `numbers` are read as typed in the user's locale. */
function readFields(
  formData: FormData,
  names: { readonly text: readonly string[]; readonly numbers: readonly string[] },
): Record<string, string> | undefined {
  const { formatLocale } = getLocaleFromForm(formData);
  const fields: Record<string, string> = {};
  for (const name of [...names.text, ...names.numbers]) {
    const raw = formData.get(name);
    if (typeof raw !== "string" || raw.trim() === "") continue;
    const value = names.numbers.includes(name) ? parseLocalizedDecimal(raw.trim(), formatLocale) : raw.trim();
    if (value === undefined) return undefined;
    fields[name] = value;
  }
  return fields;
}

function createDependencies() {
  const db = getDatabase();
  return {
    investments: createInvestmentRepository(db),
    accounts: createAccountRepository(db),
    balances: createBalanceRepository(db),
    resolutions: createResolutionRepository(db),
    sourcePrices: createSourcePriceRepository(db),
    marketData: createMarketDataProvider(getServerEnv()),
    asOf: getBusinessDate({ now: new Date(), timeZone: getServerEnv().BUSINESS_TIME_ZONE }),
  };
}

const INVALID_REQUEST = { ok: false, code: "invalid_request" } as const;
const INVALID_AMOUNT = { ok: false, code: "invalid_amount" } as const;

/** Adds a share, fund or coin with the units held. */
export async function addInvestmentAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const fields = readFields(formData, {
    text: ["accountId", "product", "name", "symbol", "currency", "date"],
    numbers: ["quantity", "cost", "price"],
  });
  if (fields === undefined) return INVALID_AMOUNT;
  const [instrumentType, aliasKey] = (fields["product"] ?? "").split(":");
  const input = addInvestmentInputSchema.safeParse({ ...fields, instrumentType, aliasKey });
  if (!input.success) return INVALID_REQUEST;
  const added = await addInvestment(context.value, input.data, createDependencies());
  if (!added.ok) return { ok: false, code: added.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Records a purchase, a sale, a dividend, a split or a fee. */
export async function recordInvestmentEntryAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const fields = readFields(formData, {
    text: ["positionId", "type", "date", "moneyPositionId"],
    numbers: ["quantity", "amount", "fee", "ratio"],
  });
  if (fields === undefined) return INVALID_AMOUNT;
  const input = recordInvestmentEntryInputSchema.safeParse(fields);
  if (!input.success) return INVALID_REQUEST;
  const recorded = await recordInvestmentEntry(context.value, input.data, createDependencies());
  if (!recorded.ok) return { ok: false, code: recorded.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Undoes something recorded (appends its reversal). */
export async function undoInvestmentEntryAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = undoInvestmentEntryInputSchema.safeParse({
    positionId: formData.get("positionId"),
    activityId: formData.get("activityId"),
  });
  if (!input.success) return INVALID_REQUEST;
  const undone = await undoInvestmentEntry(context.value, input.data, createDependencies());
  if (!undone.ok) return { ok: false, code: undone.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Says how many units there are now. */
export async function setUnitsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const fields = readFields(formData, { text: ["positionId", "date"], numbers: ["quantity", "cost"] });
  if (fields === undefined) return INVALID_AMOUNT;
  const input = setUnitsInputSchema.safeParse(fields);
  if (!input.success) return INVALID_REQUEST;
  const saved = await setUnits(context.value, input.data, createDependencies());
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Records what one unit was worth on a date. */
export async function setPriceAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const fields = readFields(formData, { text: ["positionId", "date"], numbers: ["price"] });
  if (fields === undefined) return INVALID_AMOUNT;
  const input = setPriceInputSchema.safeParse(fields);
  if (!input.success) return INVALID_REQUEST;
  const saved = await setPrice(context.value, input.data, createDependencies());
  if (!saved.ok) return { ok: false, code: saved.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** What a search found, or why it couldn't be done. */
export type PriceSearchResult =
  { readonly ok: true; readonly matches: readonly InstrumentMatch[] } | Extract<ActionResult, { ok: false }>;

/** Searches the price source by name or symbol. */
export async function searchPriceSourceAction(
  _previous: PriceSearchResult | null,
  formData: FormData,
): Promise<PriceSearchResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = searchPriceSourceInputSchema.safeParse({ query: formData.get("query") });
  if (!input.success) return INVALID_REQUEST;
  const found = await searchPriceSource(context.value, input.data, createDependencies());
  return found.ok ? { ok: true, matches: found.value } : { ok: false, code: found.error.code };
}

/** Makes an investment follow a symbol's prices. */
export async function followPriceAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = followPriceInputSchema.safeParse({
    positionId: formData.get("positionId"),
    symbol: formData.get("symbol"),
    priceUnit: formData.get("priceUnit"),
  });
  if (!input.success) return INVALID_REQUEST;
  const followed = await followPrice(context.value, input.data, createDependencies());
  if (!followed.ok) return { ok: false, code: followed.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Goes back to typing an investment's prices. */
export async function stopFollowingPriceAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const context = await getRequestTenantContext();
  if (!context.ok) return { ok: false, code: context.error.code };
  const input = stopFollowingPriceInputSchema.safeParse({ positionId: formData.get("positionId") });
  if (!input.success) return INVALID_REQUEST;
  const stopped = await stopFollowingPrice(context.value, input.data, createDependencies());
  if (!stopped.ok) return { ok: false, code: stopped.error.code };
  revalidatePath("/", "layout");
  return { ok: true };
}
