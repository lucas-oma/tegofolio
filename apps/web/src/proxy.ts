// SPDX-License-Identifier: AGPL-3.0-only
import createMiddleware from "next-intl/middleware";

import { routing } from "./i18n/routing";

/** Resolves the UI language for every page request (URL prefix, cookie, then `Accept-Language`). */
export default createMiddleware(routing);

export const config = {
  // Every path except API routes, Next.js internals and files with an extension.
  matcher: ["/((?!api|_next|_vercel|.*\\..*).*)"],
};
