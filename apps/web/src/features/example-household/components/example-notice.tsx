// SPDX-License-Identifier: AGPL-3.0-only
import { Card } from "@tego/ui";
import { getTranslations } from "next-intl/server";

import { DeleteForm } from "../../../components/forms/delete-form";
import { getDatabase } from "../../../server/database";
import { getRequestTenantContext } from "../../../server/request-tenant-context";
import { deleteExampleAction } from "../actions";
import { createExampleRepository } from "../example-repository";
import { LeaveExampleForm } from "./leave-example-form";

/** On every screen of an example household: that it's an example, and how to leave or delete it. */
export async function ExampleNotice() {
  const context = await getRequestTenantContext();
  if (!context.ok) return null;
  const { tenantId } = context.value;
  if (!(await createExampleRepository(getDatabase()).isExample(tenantId))) return null;
  const t = await getTranslations("example");
  return (
    <Card role="note" className="mb-8 flex flex-col gap-4 bg-surface shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium">{t("notice")}</p>
        <LeaveExampleForm />
      </div>
      <DeleteForm
        id={tenantId}
        title={t("delete")}
        hint={t("deleteHint")}
        confirm={t("confirmDelete")}
        action={deleteExampleAction}
      />
    </Card>
  );
}
