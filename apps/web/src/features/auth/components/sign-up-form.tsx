// SPDX-License-Identifier: AGPL-3.0-only
"use client";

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
    <form action={handleSubmit}>
      <h1>{t("auth.signUp.title")}</h1>
      <label>
        {t("auth.fields.name")}
        <input name="name" type="text" autoComplete="name" required />
      </label>
      <label>
        {t("auth.fields.email")}
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        {t("auth.fields.password")}
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={minPasswordLength}
          required
        />
        <small>{t("auth.fields.passwordHint", { minLength: minPasswordLength })}</small>
      </label>
      {errorCode === undefined ? null : <p role="alert">{t(`errors.${errorCode}`)}</p>}
      <button type="submit" disabled={isPending}>
        {isPending ? t("auth.pending") : t("auth.signUp.submit")}
      </button>
      <p>
        {t("auth.signUp.hasAccount")} <Link href="/sign-in">{t("auth.signUp.toSignIn")}</Link>
      </p>
    </form>
  );
}
