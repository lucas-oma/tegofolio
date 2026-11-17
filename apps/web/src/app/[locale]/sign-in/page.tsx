// SPDX-License-Identifier: AGPL-3.0-only
import { LocaleSwitcher } from "../../../components/locale-switcher";
import { SignInForm } from "../../../features/auth/components/sign-in-form";

export default function SignInPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-surface px-4 py-12">
      <SignInForm />
      <LocaleSwitcher />
    </main>
  );
}
