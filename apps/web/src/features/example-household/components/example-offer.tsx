// SPDX-License-Identifier: AGPL-3.0-only
import { listDemoJurisdictions } from "@tego/jurisdictions-loader/demo";
import { getLocale } from "next-intl/server";

import { getDatabase } from "../../../server/database";
import { type TenantContext } from "../../../server/tenant-context";
import { createExampleRepository } from "../example-repository";
import { OpenExampleForm } from "./open-example-form";

/** Offers the example household from the person's own one; nothing inside an example. */
export async function ExampleOffer({ context }: { readonly context: TenantContext }) {
  const example = await createExampleRepository(getDatabase()).findExample(context.userId);
  if (example === context.tenantId) return null;
  const countryNames = new Intl.DisplayNames([await getLocale()], { type: "region" });
  return (
    <OpenExampleForm
      hasExample={example !== undefined}
      jurisdictions={listDemoJurisdictions().map((code) => ({
        value: code,
        label: countryNames.of(code.toUpperCase()) ?? code,
      }))}
    />
  );
}
