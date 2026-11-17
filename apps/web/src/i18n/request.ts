// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation";
import * as rootParams from "next/root-params";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";

import type messages from "../../messages/es.json";
import { routing, type Locale } from "./routing";

type Messages = typeof messages;

/** One loader per supported language. Adding a language means adding its catalog here. */
const messageLoaders = {
  es: async () => (await import("../../messages/es.json")).default,
  en: async () => (await import("../../messages/en.json")).default,
} satisfies Record<Locale, () => Promise<Messages>>;

export default getRequestConfig(async ({ locale: explicitLocale }) => {
  // Route handlers and server actions pass `locale` explicitly; pages and layouts use the root param.
  const requested = explicitLocale ?? (await rootParams.locale());
  if (!hasLocale(routing.locales, requested)) {
    notFound();
  }
  return { locale: requested, messages: await messageLoaders[requested]() };
});
