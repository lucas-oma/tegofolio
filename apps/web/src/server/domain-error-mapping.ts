// SPDX-License-Identifier: AGPL-3.0-only
import { assertNever, type DomainError } from "@tego/core";

/** Every expected error code the app can return. Each has a message under `errors.<code>`. */
export type AppErrorCode =
  | "invalid_request"
  | "not_found"
  | "account_not_found"
  | "institution_not_found"
  | "product_not_available"
  | "missing_fx_rate"
  | "position_not_found"
  | "product_at_failed_institution"
  | "product_has_payments"
  | "product_renewed"
  | "product_moved"
  | "renewal_start_fixed"
  | "recorded_payments_conflict"
  | "account_has_products"
  | "overdue_exceeds_debt"
  | "units_not_held"
  | "not_enough_money"
  | "money_already_spent"
  | "units_sold_later"
  | "entry_before_start"
  | "investment_has_entries"
  | "date_in_future"
  | "asset_already_sold"
  | "automatic_prices_off"
  | "price_unit_mismatch"
  | "price_symbol_not_found"
  | "price_service_limit"
  | "price_service_unavailable"
  | "status_in_future"
  | "status_already_marked"
  | "nothing_to_settle"
  | "settlement_incomplete"
  | "settlement_outdated"
  | "netted_exceeds_debts"
  | "already_settled"
  | "settlement_has_payments"
  | "payment_exceeds_claims"
  | "transfer_in_use"
  | "terms_not_available"
  | "payment_before_failure"
  | "expected_exceeds_claim"
  | "ends_before_start"
  | "no_products_chosen"
  | "no_place_chosen"
  | "invalid_stored_terms"
  | "calendar_not_found"
  | "invalid_terms"
  | "payment_not_found"
  | "payment_cancelled"
  | "receipt_in_future"
  | "not_matured"
  | "already_renewed"
  | "owner_already_added"
  | "last_household_owner"
  | "unauthenticated"
  | "forbidden"
  | "no_active_tenant"
  | "invalid_credentials"
  | "wrong_password"
  | "household_name_mismatch"
  | "last_household"
  | "too_many_households"
  | "copy_invalid"
  | "copy_too_large"
  | "copy_too_new"
  | "copy_needs_references"
  | "too_many_api_keys"
  | "api_key_read_only"
  | "idempotency_key_reused"
  | "currency_mismatch"
  | "product_valued_from_terms"
  | "goal_name_taken"
  | "account_over_assigned"
  | "email_taken"
  | "weak_password"
  | "rate_limited"
  | "unexpected";

/** An expected failure returned by services. */
export type AppError = DomainError<AppErrorCode>;

/** The single place that maps error codes to HTTP status codes (CONTRIBUTING §3). */
export function toHttpStatus(code: AppErrorCode): number {
  switch (code) {
    case "invalid_request":
    case "no_products_chosen":
    case "no_place_chosen":
      return 400;
    case "not_found":
    case "account_not_found":
    case "institution_not_found":
    case "position_not_found":
    case "payment_not_found":
    case "nothing_to_settle":
      return 404;
    case "payment_cancelled":
    case "already_renewed":
    case "owner_already_added":
    case "last_household_owner":
    case "status_already_marked":
    case "settlement_incomplete":
    case "settlement_outdated":
    case "already_settled":
    case "settlement_has_payments":
    case "product_at_failed_institution":
    case "product_has_payments":
    case "product_renewed":
    case "product_moved":
    case "renewal_start_fixed":
    case "recorded_payments_conflict":
    case "account_has_products":
    case "units_sold_later":
    case "money_already_spent":
    case "investment_has_entries":
    case "asset_already_sold":
    case "automatic_prices_off":
    case "too_many_api_keys":
    case "last_household":
    case "too_many_households":
    case "goal_name_taken":
    case "account_over_assigned":
    case "copy_needs_references":
    case "idempotency_key_reused":
    case "product_valued_from_terms":
      return 409;
    case "invalid_stored_terms":
    case "calendar_not_found":
    case "invalid_terms":
    case "wrong_password":
    case "household_name_mismatch":
    case "copy_invalid":
    case "copy_too_new":
    case "currency_mismatch":
    case "receipt_in_future":
    case "not_matured":
    case "overdue_exceeds_debt":
    case "units_not_held":
    case "not_enough_money":
    case "entry_before_start":
    case "date_in_future":
    case "price_unit_mismatch":
    case "price_symbol_not_found":
    case "status_in_future":
    case "netted_exceeds_debts":
    case "payment_exceeds_claims":
    case "transfer_in_use":
    case "terms_not_available":
    case "payment_before_failure":
    case "expected_exceeds_claim":
    case "ends_before_start":
      return 422;
    case "product_not_available":
      return 422;
    case "missing_fx_rate":
      return 409;
    case "unauthenticated":
    case "invalid_credentials":
      return 401;
    case "forbidden":
    case "no_active_tenant":
    case "api_key_read_only":
      return 403;
    case "email_taken":
      return 409;
    case "weak_password":
      return 422;
    case "copy_too_large":
      return 413;
    case "rate_limited":
      return 429;
    case "unexpected":
      return 500;
    case "price_service_limit":
    case "price_service_unavailable":
      return 503;
    default:
      return assertNever(code);
  }
}

/** The single place that maps error codes to message keys (`errors.<code>`). */
export function toMessageKey(code: AppErrorCode): `errors.${AppErrorCode}` {
  return `errors.${code}`;
}

/** Error body for the public API (CONTRIBUTING §16.9). */
export function toErrorBody(error: AppError): {
  readonly error: { readonly code: AppErrorCode; readonly message: string; readonly details: unknown };
} {
  return { error: { code: error.code, message: toMessageKey(error.code), details: error.details ?? {} } };
}
