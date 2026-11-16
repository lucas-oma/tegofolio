// SPDX-License-Identifier: AGPL-3.0-only
import "server-only";

import { getServerEnv } from "../env";
import { createLogger, type Logger } from "./logger";

let cachedLogger: Logger | undefined;

/** The app's logger, configured from `LOG_LEVEL`. */
export function getLogger(): Logger {
  cachedLogger ??= createLogger({ level: getServerEnv().LOG_LEVEL, service: "tego-web" });
  return cachedLogger;
}
