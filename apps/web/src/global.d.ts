// SPDX-License-Identifier: AGPL-3.0-only
import type messages from "../messages/es.json";
import { type routing } from "./i18n/routing";

// Typed i18n: an unknown message key or a wrong locale is a compile error. Spanish is the reference
// catalog; every other catalog must have the same keys.
declare module "next-intl" {
  // Module augmentation requires an interface (a type alias can't merge with the library's declaration).
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof messages;
  }
}
