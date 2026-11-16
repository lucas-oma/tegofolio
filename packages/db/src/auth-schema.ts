// SPDX-License-Identifier: AGPL-3.0-only
import * as authTables from "./schema/auth";

/**
 * Auth tables keyed by the model names configured in the auth service. It's a plain copy because the
 * database client iterates the schema module's exports and can't handle a nested module namespace.
 */
export const authSchema = { ...authTables };
