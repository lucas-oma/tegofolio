// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FormError } from "../../../components/forms/form-error";
import { createApiKeyAction, type CreateApiKeyResult } from "../actions";
import {
  API_KEY_ACCESSES,
  API_KEY_LIFETIMES,
  DEFAULT_API_KEY_LIFETIME,
  type ApiKeyAccess,
} from "../api-key-options";

const MAX_NAME_LENGTH = 50;

/** Creates a key and shows it, once. */
export function CreateApiKeyForm({ householdName }: { readonly householdName: string }) {
  const t = useTranslations("apiKeys");
  const tForms = useTranslations("forms");
  const [name, setName] = useState("");
  const [lifetime, setLifetime] = useState(String(DEFAULT_API_KEY_LIFETIME));
  const [access, setAccess] = useState<ApiKeyAccess>("read");
  const [result, setResult] = useState<CreateApiKeyResult | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(form: FormData): Promise<void> {
    setIsPending(true);
    const created = await createApiKeyAction(form);
    setIsPending(false);
    setResult(created);
    if (created.ok) {
      setName("");
      setAccess("read");
    }
  }

  if (result?.ok === true) {
    return (
      <NewKey
        value={result.key}
        onDone={() => {
          setResult(null);
        }}
      />
    );
  }
  return (
    <Card>
      <form action={handleSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-insight font-medium">{t("create")}</h2>
          <p className="text-meta text-muted-foreground">{t("createLead", { household: householdName })}</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("name")}
              <Input
                name="name"
                required
                maxLength={MAX_NAME_LENGTH}
                autoComplete="off"
                aria-describedby="api-key-name-hint"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </label>
            <p id="api-key-name-hint" className="text-meta text-muted-foreground">
              {t("nameHint")}
            </p>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("lifetime")}
            <select
              name="lifetimeDays"
              className="h-10 w-full rounded-md bg-input px-3 text-base text-foreground"
              value={lifetime}
              onChange={(event) => {
                setLifetime(event.target.value);
              }}
            >
              {API_KEY_LIFETIMES.map((days) => (
                <option key={days} value={days}>
                  {t(`lifetimes.${days}`)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-col gap-1.5">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("password")}
              <Input
                name="password"
                type="password"
                autoComplete="current-password"
                aria-describedby="api-key-password-hint"
                required
              />
            </label>
            <p id="api-key-password-hint" className="text-meta text-muted-foreground">
              {t("passwordHint")}
            </p>
          </div>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">{t("access")}</legend>
          {API_KEY_ACCESSES.map((option) => (
            <label key={option} className="flex items-start gap-3 text-sm">
              <input
                type="radio"
                name="access"
                value={option}
                className="mt-0.5 size-4 shrink-0 accent-primary"
                checked={access === option}
                onChange={() => {
                  setAccess(option);
                }}
              />
              {t(`accessOptions.${option}`)}
            </label>
          ))}
          {access === "read_write" ? (
            <p
              role="status"
              className="rounded-md bg-uncovered-soft px-3 py-2 text-sm text-uncovered-foreground"
            >
              {t("writeWarning")}
            </p>
          ) : null}
        </fieldset>
        <FormError state={result} />
        <Button type="submit" disabled={isPending} className="self-start">
          {isPending ? tForms("saving") : t("submit")}
        </Button>
      </form>
    </Card>
  );
}

function NewKey({ value, onDone }: { readonly value: string; readonly onDone: () => void }) {
  const t = useTranslations("apiKeys");
  const [isCopied, setIsCopied] = useState(false);

  async function copy(): Promise<void> {
    // Browsers only allow copying on secure pages; elsewhere the field can still be selected by hand.
    try {
      await navigator.clipboard.writeText(value);
      setIsCopied(true);
    } catch {
      setIsCopied(false);
    }
  }

  return (
    <Card className="flex flex-col gap-5">
      <div role="status" className="flex flex-col gap-1">
        <h2 className="font-serif text-insight font-medium">{t("createdTitle")}</h2>
        <p className="text-muted-foreground">{t("createdLead")}</p>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("key")}
        <Input
          readOnly
          value={value}
          className="font-mono text-sm"
          onFocus={(event) => {
            event.target.select();
          }}
        />
      </label>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void copy()}>{isCopied ? t("copied") : t("copy")}</Button>
        <Button variant="outline" onClick={onDone}>
          {t("done")}
        </Button>
      </div>
    </Card>
  );
}
