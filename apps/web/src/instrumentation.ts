// SPDX-License-Identifier: AGPL-3.0-only

/** Runs once when the server starts: fail fast on missing or invalid configuration. */
export async function register(): Promise<void> {
  if (process.env["NEXT_RUNTIME"] === "nodejs") {
    const { getServerEnv } = await import("./env");
    getServerEnv();
  }
}
