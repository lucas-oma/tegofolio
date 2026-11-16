// SPDX-License-Identifier: AGPL-3.0-only

declare const brandSymbol: unique symbol;

/**
 * Nominal ("branded") type: a `T` that can only be created through a validating constructor, so values
 * that are easy to mix up (an account id vs a position id, a date string vs any string) can't be swapped
 * by accident.
 */
export type Brand<T, Name extends string> = T & { readonly [brandSymbol]: Name };
