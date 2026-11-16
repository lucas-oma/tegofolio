// SPDX-License-Identifier: AGPL-3.0-only
import { SignInForm } from "../../../features/auth/components/sign-in-form";

export default function SignInPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4 py-12">
      <SignInForm />
    </main>
  );
}
