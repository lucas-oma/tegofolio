// SPDX-License-Identifier: AGPL-3.0-only
import { toNextJsHandler } from "better-auth/next-js";

import { getAuth } from "../../../../server/auth/get-auth";

/** Sign-up, sign-in, sign-out, sessions, households, 2FA and API keys. */
export async function GET(request: Request): Promise<Response> {
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request): Promise<Response> {
  return toNextJsHandler(getAuth()).POST(request);
}
