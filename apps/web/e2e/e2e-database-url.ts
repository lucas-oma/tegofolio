// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The browser tests' own database: the configured one's name plus `_e2e`, on the same server. Tests never
 * touch the development database, so their results don't depend on what's in it.
 */
export function toE2eDatabaseUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  const name = url.pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error("DATABASE_URL must name a database (letters, digits, _)");
  url.pathname = `/${name.endsWith("_e2e") ? name : `${name}_e2e`}`;
  return url.toString();
}
