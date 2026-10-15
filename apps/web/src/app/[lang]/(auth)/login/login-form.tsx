"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { authClient, signIn } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

export function LoginForm() {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const identifier = String(form.get("identifier")).trim();
    const password = String(form.get("password"));
    const isEmail = identifier.includes("@");

    setPending(true);
    setError(null);
    setUnverifiedEmail(null);

    // On accepte l'email ou le pseudo dans le même champ.
    const { error } = isEmail
      ? await signIn.email({ email: identifier, password })
      : await signIn.username({ username: identifier, password });

    if (error) {
      setPending(false);
      setError(authErrorMessage(error));
      if (error.code === "EMAIL_NOT_VERIFIED" && isEmail) setUnverifiedEmail(identifier);
      return;
    }
    router.push("/play");
    router.refresh();
  }

  async function resendVerification() {
    if (!unverifiedEmail) return;
    const { error } = await authClient.sendVerificationEmail({ email: unverifiedEmail, callbackURL: "/play" });
    if (error) toast.error(authErrorMessage(error));
    else toast.success(t("auth.login.verificationResent"));
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field id="identifier" label={t("auth.login.identifier")} autoComplete="username" required />
      <Field
        id="password"
        label={t("auth.password")}
        type="password"
        autoComplete="current-password"
        required
        extra={
          <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground">
            {t("auth.login.forgot")}
          </Link>
        }
      />
      <FormError message={error} />
      {unverifiedEmail && (
        <Button type="button" variant="link" className="h-auto p-0" onClick={resendVerification}>
          {t("auth.login.resend")}
        </Button>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? t("auth.login.submitting") : t("auth.login.submit")}
      </Button>
    </form>
  );
}
