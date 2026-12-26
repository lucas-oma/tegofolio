// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { followPriceAction, searchPriceSourceAction, stopFollowingPriceAction } from "../actions";

type PriceSourcePanelProps = {
  readonly positionId: string;
  readonly currency: string;
  readonly isCoin: boolean;
  /** The symbol its prices follow; `undefined` if they're typed. */
  readonly followedSymbol: string | undefined;
  /** Whether this deployment has automatic prices. */
  readonly isAvailable: boolean;
};

const labelClass = "flex min-w-0 grow flex-col gap-1.5 text-sm font-medium";

/** Chooses where an investment's prices come from: a symbol found in the price source, or typed by hand. */
export function PriceSourcePanel(props: PriceSourcePanelProps) {
  const { positionId, currency, isCoin, followedSymbol, isAvailable } = props;
  const t = useTranslations("investments.automaticPrice");
  if (followedSymbol !== undefined) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm">{t(isAvailable ? "following" : "paused", { symbol: followedSymbol })}</p>
        <StopForm positionId={positionId} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-meta text-muted-foreground">{t("hint")}</p>
      {isCoin ? (
        <CoinForm positionId={positionId} currency={currency} />
      ) : (
        <SearchForm positionId={positionId} currency={currency} />
      )}
      <p className="text-meta text-muted-foreground">{t("privacy")}</p>
    </div>
  );
}

function StopForm({ positionId }: { readonly positionId: string }) {
  const t = useTranslations("investments.automaticPrice");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(stopFollowingPriceAction, null);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <input type="hidden" name="positionId" value={positionId} />
      <Button type="submit" variant="outline" disabled={isPending}>
        {isPending ? tForms("saving") : t("stop")}
      </Button>
      <FormError state={state} />
    </form>
  );
}

type SearchProps = { readonly positionId: string; readonly currency: string };

/** Coins are asked for by their code: the source's search doesn't cover them. */
function CoinForm({ positionId, currency }: SearchProps) {
  const t = useTranslations("investments.automaticPrice");
  const tForms = useTranslations("forms");
  const [state, action, isPending] = useActionState(followPriceAction, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="positionId" value={positionId} />
      <input type="hidden" name="priceUnit" value={currency} />
      <div className="flex flex-wrap items-end gap-3">
        <label className={labelClass}>
          {t("coin")}
          <Input name="symbol" required maxLength={30} placeholder={t("coinHint")} autoComplete="off" />
        </label>
        <Button type="submit" variant="outline" disabled={isPending}>
          {isPending ? tForms("saving") : t("useCoin")}
        </Button>
      </div>
      <FormError state={state} />
    </form>
  );
}

function SearchForm({ positionId, currency }: SearchProps) {
  const t = useTranslations("investments.automaticPrice");
  const [found, search, isSearching] = useActionState(searchPriceSourceAction, null);
  const [followed, follow, isSaving] = useActionState(followPriceAction, null);
  return (
    <div className="flex flex-col gap-3">
      <form action={search} className="flex flex-wrap items-end gap-3">
        <label className={labelClass}>
          {t("search")}
          <Input name="query" required maxLength={60} autoComplete="off" />
        </label>
        <Button type="submit" variant="outline" disabled={isSearching}>
          {isSearching ? t("searching") : t("searchButton")}
        </Button>
      </form>
      <FormError state={found} />
      <FormError state={followed} />
      <div aria-live="polite">
        {found?.ok !== true ? null : found.matches.length === 0 ? (
          <p className="text-sm">{t("none")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {found.matches.map(({ symbol, name, kind, region, priceUnit }) => (
              <li key={symbol} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{name}</span>
                  <span className="text-meta text-muted-foreground">
                    {[symbol, kind, region, priceUnit].join(" · ")}
                  </span>
                </span>
                {priceUnit === currency ? (
                  <form action={follow}>
                    <input type="hidden" name="positionId" value={positionId} />
                    <input type="hidden" name="symbol" value={symbol} />
                    <input type="hidden" name="priceUnit" value={priceUnit} />
                    <Button
                      type="submit"
                      variant="outline"
                      disabled={isSaving}
                      aria-label={t("useNamed", { symbol, name })}
                    >
                      {t("use")}
                    </Button>
                  </form>
                ) : (
                  <span className="text-meta text-muted-foreground">
                    {t("otherUnit", { unit: priceUnit, currency })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
