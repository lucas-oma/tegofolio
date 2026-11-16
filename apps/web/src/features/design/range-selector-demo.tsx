// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { SegmentedControl } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

/** Interactive segmented control for the design page. */
export function RangeSelectorDemo() {
  const t = useTranslations("ranges");
  const [value, setValue] = useState("threeMonths");
  const options = (["oneMonth", "threeMonths", "sixMonths", "oneYear", "all"] as const).map((key) => ({
    value: key,
    label: t(key),
  }));
  return <SegmentedControl options={options} value={value} onValueChange={setValue} label={t("label")} />;
}
