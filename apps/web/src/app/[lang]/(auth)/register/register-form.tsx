"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FormError } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import { authClient, signUp } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { MIN_AGE } from "@/lib/legal";
import { useUsernameCheck } from "@/lib/use-username-check";
import { USERNAME_MAX, USERNAME_MIN } from "@/lib/username";

export function RegisterForm() {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const usernameCheck = useUsernameCheck();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const username = String(form.get("username")).trim();
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));

    if (password !== form.get("confirm")) {
      setPasswordError(t("auth.passwordMismatch"));
      return;
    }
    setPasswordError(null);
    if (!(await usernameCheck.check(username))) return;

    setPending(true);
    setError(null);
    const { error } = await signUp.email({
      email,
      password,
      name: username,
      username,
      displayUsername: username,
      callbackURL: "/play",
    });
    setPending(false);
    if (error) {
      setError(authErrorMessage(error));
      return;
    }
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <div className="flex flex-col items-center gap-3 text-center">
        <MailCheck className="size-10 text-primary" />
        <p className="font-medium">{t("auth.register.checkInbox")}</p>
        <p className="text-sm text-muted-foreground">
          {rich(t("auth.register.sent", { email: "<email>x</email>" }), {
            email: () => <span className="text-foreground">{sentTo}</span>,
          })}
        </p>
        <Button variant="link" onClick={() => authClient.sendVerificationEmail({ email: sentTo, callbackURL: "/play" })}>
          {t("auth.register.resend")}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field
        id="username"
        label={t("auth.username")}
        autoComplete="username"
        required
        minLength={USERNAME_MIN}
        maxLength={USERNAME_MAX}
        hint={t("username.hint", { min: USERNAME_MIN, max: USERNAME_MAX })}
        error={usernameCheck.error}
        onBlur={(e) => e.currentTarget.value && usernameCheck.check(e.currentTarget.value.trim())}
        onChange={usernameCheck.reset}
      />
      <Field id="email" label={t("auth.email")} type="email" autoComplete="email" required />
      <Field
        id="password"
        label={t("auth.password")}
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
        hint={t("auth.passwordHint")}
      />
      <Field
        id="confirm"
        label={t("auth.confirmPassword")}
        type="password"
        autoComplete="new-password"
        required
        error={passwordError}
      />
      <label className="flex items-start gap-2 text-sm text-muted-foreground">
        <input type="checkbox" name="terms" required className="mt-0.5 size-4 accent-primary" />
        <span>
          {rich(t("auth.register.terms", { age: MIN_AGE }), {
            terms: (c) => (
              <Link href="/cgu" target="_blank" className="text-primary hover:underline">
                {c}
              </Link>
            ),
            privacy: (c) => (
              <Link href="/confidentialite" target="_blank" className="text-primary hover:underline">
                {c}
              </Link>
            ),
          })}
        </span>
      </label>
      <FormError message={error} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? t("auth.register.submitting") : t("auth.register.submit")}
      </Button>
    </form>
  );
}
