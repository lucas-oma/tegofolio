// SPDX-License-Identifier: AGPL-3.0-only
import { organizationClient, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Browser-side auth calls (same origin as the app). */
export const authClient = createAuthClient({ plugins: [organizationClient(), twoFactorClient()] });
