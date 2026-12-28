// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { z } from "zod";

import { useRouter } from "../../../i18n/navigation";
import { MAX_COPY_BYTES } from "../copy-limits";

/** What can go wrong with a file; anything else is shown as unexpected. */
const loadErrorSchema = z.object({
  error: z.object({
    code: z.enum([
      "copy_invalid",
      "copy_too_large",
      "copy_too_new",
      "copy_needs_references",
      "too_many_households",
      "unauthenticated",
    ]),
    details: z.object({ missing: z.array(z.string()).optional() }),
  }),
});
const loadedSchema = z.object({ name: z.string() });

type LoadState =
  | { readonly status: "loaded"; readonly name: string }
  | {
      readonly status: "failed";
      readonly code: z.infer<typeof loadErrorSchema>["error"]["code"] | "unexpected";
      readonly missing: readonly string[];
    };

async function sendCopy(file: File): Promise<LoadState> {
  if (file.size > MAX_COPY_BYTES) return { status: "failed", code: "copy_too_large", missing: [] };
  try {
    const response = await fetch("/api/household-copies", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: file,
    });
    const answer: unknown = await response.json();
    if (response.ok) return { status: "loaded", name: loadedSchema.parse(answer).name };
    const { code, details } = loadErrorSchema.parse(answer).error;
    return { status: "failed", code, missing: details.missing ?? [] };
  } catch {
    return { status: "failed", code: "unexpected", missing: [] };
  }
}

/** Loads a full copy as a new household (ADR-0040 §4). */
export function LoadCopyForm() {
  const t = useTranslations("householdCopy");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | undefined>();
  const [state, setState] = useState<LoadState | undefined>();
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(): Promise<void> {
    if (file === undefined) return;
    setIsPending(true);
    setState(undefined);
    const result = await sendCopy(file);
    setState(result);
    setIsPending(false);
    // The browser empties the field too, so a second click can't load it twice.
    setFile(undefined);
    if (result.status === "loaded") router.refresh();
  }

  return (
    <Card>
      <form action={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-insight font-medium">{t("loadTitle")}</h2>
          <p className="text-meta text-muted-foreground">{t("loadLead")}</p>
        </div>
        <label htmlFor={`${id}-file`} className="flex flex-col gap-1.5 text-sm font-medium">
          {t("file")}
          <input
            id={`${id}-file`}
            type="file"
            accept=".json,application/json"
            className="text-sm file:mr-3 file:rounded-full file:border-0 file:bg-secondary file:px-4 file:py-2 file:font-semibold"
            onChange={(event) => {
              setFile(event.target.files?.[0]);
              setState(undefined);
            }}
          />
        </label>
        <Button type="submit" disabled={file === undefined || isPending} className="self-start">
          {isPending ? t("loading") : t("load")}
        </Button>
        {state?.status === "failed" ? (
          <div role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            <p>{tErrors(state.code)}</p>
            {state.missing.length === 0 ? null : <p>{t("missing", { names: state.missing.join(", ") })}</p>}
          </div>
        ) : null}
        {state?.status === "loaded" ? (
          <p role="status" className="text-sm font-semibold">
            {t("loaded", { name: state.name })}
          </p>
        ) : null}
      </form>
    </Card>
  );
}
