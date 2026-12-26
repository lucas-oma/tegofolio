// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { SegmentedControl } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { useRouter } from "../../../i18n/navigation";
import { HISTORY_RANGES, type HistoryRange } from "../history-range";

/** Chooses how far back the page goes. The range is in the address, so it can be opened again. */
export function HistoryRangeSelector({ range }: { readonly range: HistoryRange }) {
  const t = useTranslations("ranges");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <SegmentedControl
      options={HISTORY_RANGES.map((value) => ({ value, label: t(value) }))}
      value={range}
      onValueChange={(value) => {
        startTransition(() => {
          router.replace(`/net-worth?range=${value}`, { scroll: false });
        });
      }}
      label={t("label")}
      className={isPending ? "self-start opacity-60" : "self-start"}
    />
  );
}
