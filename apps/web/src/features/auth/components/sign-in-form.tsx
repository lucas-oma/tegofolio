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

/** Email + password sign-in. On success it goes to the home page. */
export function SignInForm() {
  const t = useTranslations();
  const router = useRouter();
  const [errorCode, setErrorCode] = useState<AppErrorCode | undefined>(undefined);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(form: FormData): Promise<void> {
    setIsPending(true);
    setErrorCode(undefined);
    const { error } = await authClient.signIn.email({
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
        <h1 className="font-serif text-page-title font-bold">{t("auth.signIn.title")}</h1>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("auth.fields.email")}
          <Input name="email" type="email" autoComplete="email" required />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("auth.fields.password")}
          <Input name="password" type="password" autoComplete="current-password" required />
        </label>
        {errorCode === undefined ? null : (
          <p role="alert" className="rounded-md bg-loss-soft px-3 py-2 text-sm text-loss-foreground">
            {t(`errors.${errorCode}`)}
          </p>
        )}
        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? t("auth.pending") : t("auth.signIn.submit")}
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          {t("auth.signIn.noAccount")}{" "}
          <Link
            href="/sign-up"
            className="font-medium text-brand-foreground underline-offset-4 hover:underline"
          >
            {t("auth.signIn.toSignUp")}
          </Link>
        </p>
      </form>
    </Card>
  );
}
