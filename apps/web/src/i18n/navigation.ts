// SPDX-License-Identifier: AGPL-3.0-only
import { createNavigation } from "next-intl/navigation";

import { routing } from "./routing";

/** Locale-aware replacements for Next.js navigation helpers. */
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
