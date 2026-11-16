// SPDX-License-Identifier: AGPL-3.0-only
"use client";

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
    <form action={handleSubmit}>
      <h1>{t("auth.signIn.title")}</h1>
      <label>
        {t("auth.fields.email")}
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        {t("auth.fields.password")}
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {errorCode === undefined ? null : <p role="alert">{t(`errors.${errorCode}`)}</p>}
      <button type="submit" disabled={isPending}>
        {isPending ? t("auth.pending") : t("auth.signIn.submit")}
      </button>
      <p>
        {t("auth.signIn.noAccount")} <Link href="/sign-up">{t("auth.signIn.toSignUp")}</Link>
      </p>
    </form>
  );
}
