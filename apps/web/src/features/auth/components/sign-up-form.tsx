// SPDX-License-Identifier: AGPL-3.0-only
"use client";

import { Button, Card, Input } from "@tego/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, useRouter } from "../../../i18n/navigation";
import { authClient } from "../../../lib/auth-client";
import { getFormString } from "../../../lib/get-form-string";
import { toAuthErrorCode } from "../../../lib/to-auth-error-code";
import { type AppErrorCode } from "../../../server/domain-error-mapping";

type SignUpFormProps = {
  readonly minPasswordLength: number;
};

/** Creates an account; the household is created automatically on the server. */
export function SignUpForm({ minPasswordLength }: SignUpFormProps) {
  const t = useTranslations();
  const router = useRouter();
  const [errorCode, setErrorCode] = useState<AppErrorCode | undefined>(undefined);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(form: FormData): Promise<void> {
    setIsPending(true);
    setErrorCode(undefined);
    const { error } = await authClient.signUp.email({
      name: getFormString(form, "name"),
      email: getFormString(form, "email"),
      password: getFormString(form, "password"),
    });
    setIsPending(false);
    if (error === null) {
      router.replace("/");
      router.refresh();
    } else {
      setErrorCode(toAuthErrorCode(error));
    }
  }

  return (
    <Card className="mx-auto w-full max-w-md">
      <form action={handleSubmit} className="flex flex-col gap-5">
        <h1 className="font-serif text-page-title font-bold">{t("auth.signUp.title")}</h1>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("auth.fields.name")}
          <Input name="name" type="text" autoComplete="name" required />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("auth.fields.email")}
          <Input name="email" type="email" autoComplete="email" required />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("auth.fields.password")}
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={minPasswordLength}
            required
          />
          <small className="text-meta font-normal text-muted-foreground">
            {t("auth.fields.passwordHint", { minLength: minPasswordLength })}
          </small>
        </label>
        {errorCode === undefined ? null : (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {t(`errors.${errorCode}`)}
          </p>
        )}
        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? t("auth.pending") : t("auth.signUp.submit")}
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          {t("auth.signUp.hasAccount")}{" "}
          <Link
            href="/sign-in"
            className="font-medium text-brand-foreground underline-offset-4 hover:underline"
          >
            {t("auth.signUp.toSignIn")}
          </Link>
        </p>
      </form>
    </Card>
  );
}
