"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { authClient, signIn } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

export function LoginForm() {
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
    else toast.success("Email de confirmation renvoyé.");
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field id="identifier" label="Email ou pseudo" autoComplete="username" required />
      <Field
        id="password"
        label="Mot de passe"
        type="password"
        autoComplete="current-password"
        required
        extra={
          <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground">
            Mot de passe oublié ?
          </Link>
        }
      />
      <FormError message={error} />
      {unverifiedEmail && (
        <Button type="button" variant="link" className="h-auto p-0" onClick={resendVerification}>
          Renvoyer l&apos;email de confirmation
        </Button>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Connexion…" : "Se connecter"}
      </Button>
    </form>
  );
}
