// SPDX-License-Identifier: AGPL-3.0-only
import {
  type CurrencyCode,
  type Decimal,
  type InstrumentType,
  type IsoDate,
  type Money,
  type Rate,
  type Result,
} from "@tego/core";

/*
 * Plug-in points for external data and side effects (ADR-0012). Packs register free providers, and the
 * cloud edition injects proprietary ones. Interfaces stay small, use only core types, and never expose a
 * web framework or SDK type, so a future add-on system can implement them unchanged.
 */

/** Why a provider couldn't answer. Never contains secrets or personal data. */
export type ProviderError = {
  readonly code: "unavailable" | "not_found" | "rate_limited" | "invalid_response" | "unsupported";
  readonly providerId: string;
  readonly message: string;
};

/** Identity shared by every provider. */
export type ProviderInfo = {
  /** Stable `snake_case` id, recorded as the `source` of every value it produces. */
  readonly id: string;
};

/** An exchange rate: 1 unit of `base` = `value` units of `quote`, published for `date` by `source`. */
export type FxQuote = {
  readonly base: CurrencyCode;
  readonly quote: CurrencyCode;
  readonly date: IsoDate;
  readonly value: Decimal;
  readonly source: string;
};

/** Official or market exchange rates. */
export type FxProvider = ProviderInfo & {
  readonly kind: "fx";
  /** Every rate published from `from` to `to`, both included. */
  fetchRates(options: {
    readonly base: CurrencyCode;
    readonly quotes: readonly CurrencyCode[];
    readonly from: IsoDate;
    readonly to: IsoDate;
  }): Promise<Result<readonly FxQuote[], ProviderError>>;
};

/** Price of one unit of a market-priced instrument on a date. */
export type PriceQuote = {
  readonly symbol: string;
  readonly date: IsoDate;
  readonly price: Money;
  readonly source: string;
};

/** Something a source has prices for, found by name or symbol. */
export type InstrumentMatch = {
  readonly symbol: string;
  readonly name: string;
  /** What the source calls it: a share, a fund… Shown as it is. */
  readonly kind: string;
  readonly region: string;
  /** As the source writes it. Not always a currency: some exchanges quote in hundredths of one. */
  readonly priceUnit: string;
};

/** Prices for stocks, ETFs, funds (NAV) and crypto. */
export type MarketDataProvider = ProviderInfo & {
  readonly kind: "market_data";
  /**
   * The source its prices are saved under. Coins have their own: a fund and a coin can share a symbol, and
   * their prices must never mix.
   */
  getSource(instrumentType: InstrumentType): string;
  searchInstruments(query: string): Promise<Result<readonly InstrumentMatch[], ProviderError>>;
  /** The latest closing prices of days before `before`, newest first, unadjusted for splits. */
  fetchDailyPrices(options: {
    readonly symbol: string;
    readonly instrumentType: InstrumentType;
    /** What the symbol is quoted in: sources may not repeat it with the prices. */
    readonly currency: CurrencyCode;
    /** A day still under way has no closing price, so it's left out. */
    readonly before: IsoDate;
  }): Promise<Result<readonly PriceQuote[], ProviderError>>;
};

/** A rate an institution offers for a product and term (e.g. a 180-day term deposit). */
export type RateBoardEntry = {
  readonly institutionId: string;
  readonly instrumentType: InstrumentType;
  readonly currency: CurrencyCode;
  readonly termDays: number;
  readonly rate: Rate;
  readonly date: IsoDate;
  readonly source: string;
};

/** Published deposit and bond rates per institution (benchmarks, "is my rate good?"). */
export type RateBoardProvider = ProviderInfo & {
  readonly kind: "rate_board";
  fetchRates(options: { readonly date: IsoDate }): Promise<Result<readonly RateBoardEntry[], ProviderError>>;
};

/** Status of an institution as published by its regulator. */
export type InstitutionStatusUpdate = {
  readonly institutionId: string;
  readonly status:
    | "active"
    | "under_regularization"
    | "intervened"
    | "in_resolution"
    | "in_liquidation"
    | "closed"
    | "merged";
  readonly effectiveDate: IsoDate;
  readonly source: string;
};

/** Watches regulators for interventions, resolutions and mergers. */
export type InstitutionStatusProvider = ProviderInfo & {
  readonly kind: "institution_status";
  fetchStatusUpdates(options: {
    readonly since: IsoDate;
  }): Promise<Result<readonly InstitutionStatusUpdate[], ProviderError>>;
};

/** An estimated value for a non-market asset (e.g. real estate). */
export type ValuationEstimate = {
  readonly assetReference: string;
  readonly date: IsoDate;
  readonly value: Money;
  readonly source: string;
};

/** Automated valuations for assets without a market price. */
export type ValuationProvider = ProviderInfo & {
  readonly kind: "valuation";
  estimateValue(options: {
    readonly assetReference: string;
    readonly date: IsoDate;
  }): Promise<Result<ValuationEstimate, ProviderError>>;
};

/** One parsed row of an imported file, before validation against the ledger. */
export type ImportedRow = Readonly<Record<string, string>>;

/** Turns a bank or broker statement into rows. Input is bytes, never a path or a URL. */
export type ImportParser = ProviderInfo & {
  readonly kind: "import_parser";
  /** MIME types this parser accepts, e.g. `text/csv`. */
  readonly mediaTypes: readonly string[];
  parse(file: {
    readonly bytes: Uint8Array;
    readonly mediaType: string;
  }): Promise<Result<readonly ImportedRow[], ProviderError>>;
};

/** A message to one recipient. `templateKey` and `values` are rendered in the recipient's locale. */
export type Notification = {
  readonly recipient: string;
  readonly locale: string;
  readonly templateKey: string;
  readonly values: Readonly<Record<string, string>>;
};

/** Delivers notifications (email in self-host via SMTP; more channels in the cloud). */
export type Notifier = ProviderInfo & {
  readonly kind: "notifier";
  send(notification: Notification): Promise<Result<void, ProviderError>>;
};

/** Any provider. */
export type Provider =
  | FxProvider
  | MarketDataProvider
  | RateBoardProvider
  | InstitutionStatusProvider
  | ValuationProvider
  | ImportParser
  | Notifier;

/** Provider kinds. */
export type ProviderKind = Provider["kind"];
