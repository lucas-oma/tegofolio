// SPDX-License-Identifier: AGPL-3.0-only
import { Card } from "@tego/ui";
import { getTranslations } from "next-intl/server";
import { type ReactNode } from "react";

import { Link } from "../../../i18n/navigation";
import { type ProjectionData } from "../projection-data";
import { type ProjectionStart } from "../projection-service";

type ProjectionStartViewProps = {
  readonly start: ProjectionStart;
  /** What to show once there's something to start from. */
  readonly children: (data: ProjectionData) => ReactNode;
};

/** Says what's missing to look ahead, or what isn't counted. */
export async function ProjectionStartView({ start, children }: ProjectionStartViewProps) {
  const t = await getTranslations("projection");
  if (start.status === "empty") {
    return (
      <Card className="bg-brand-soft shadow-none">
        <p>{t("empty")}</p>
      </Card>
    );
  }
  if (start.status === "missing_fx_rate") {
    return (
      <Card className="flex flex-col items-start gap-2 bg-uncovered-soft shadow-none">
        <p className="text-uncovered-foreground">
          {t("missingRate", { currencies: start.currencies.join(", ") })}
        </p>
        <Link href="/" className="text-sm text-brand-foreground underline-offset-4 hover:underline">
          {t("addRate")}
        </Link>
      </Card>
    );
  }
  return (
    <>
      {start.leftOut.length === 0 ? null : (
        <Card className="mb-8 bg-uncovered-soft shadow-none">
          <p className="text-uncovered-foreground">
            {t("missingValue", { products: start.leftOut.join(", ") })}
          </p>
        </Card>
      )}
      {children(start.data)}
    </>
  );
}
