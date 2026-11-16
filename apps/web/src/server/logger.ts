// SPDX-License-Identifier: AGPL-3.0-only
import pino, { type DestinationStream, type Logger } from "pino";

export type { Logger };

/**
 * Fields that must never reach the logs (CONTRIBUTING §6, §8): credentials, session data and personal
 * data. Logs carry ids, codes and counts instead.
 */
const REDACTED_PATHS = [
  "password",
  "*.password",
  "email",
  "*.email",
  "token",
  "*.token",
  "authorization",
  "*.authorization",
  "headers.authorization",
  "headers.cookie",
  "cookie",
  "*.cookie",
];

/** Structured JSON logs to stdout, ready for any log collector. */
export function createLogger(options: {
  readonly level: string;
  readonly service: string;
  /** Defaults to stdout; tests pass an in-memory stream. */
  readonly destination?: DestinationStream;
}): Logger {
  const settings = {
    level: options.level,
    base: { service: options.service },
    redact: { paths: REDACTED_PATHS, censor: "[redacted]" },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
  return options.destination === undefined ? pino(settings) : pino(settings, options.destination);
}
