// SPDX-License-Identifier: AGPL-3.0-only
import { SignUpForm } from "../../../features/auth/components/sign-up-form";
import { MIN_PASSWORD_LENGTH } from "../../../server/auth/create-auth";

export default function SignUpPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4 py-12">
      <SignUpForm minPasswordLength={MIN_PASSWORD_LENGTH} />
    </main>
  );
}
