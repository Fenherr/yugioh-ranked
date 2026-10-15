"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { FormError } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { authClient, signUp } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { useUsernameCheck } from "@/lib/use-username-check";
import { MIN_AGE } from "@/lib/legal";
import { USERNAME_HINT, USERNAME_MAX, USERNAME_MIN } from "@/lib/username";

export function RegisterForm() {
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
      setPasswordError("Les mots de passe ne correspondent pas.");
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
        <p className="font-medium">Vérifiez votre boîte mail</p>
        <p className="text-sm text-muted-foreground">
          Un lien de confirmation a été envoyé à <span className="text-foreground">{sentTo}</span>. Cliquez dessus pour
          activer votre compte.
        </p>
        <Button variant="link" onClick={() => authClient.sendVerificationEmail({ email: sentTo, callbackURL: "/play" })}>
          Renvoyer l&apos;email
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field
        id="username"
        label="Pseudo"
        autoComplete="username"
        required
        minLength={USERNAME_MIN}
        maxLength={USERNAME_MAX}
        hint={USERNAME_HINT}
        error={usernameCheck.error}
        onBlur={(e) => e.currentTarget.value && usernameCheck.check(e.currentTarget.value.trim())}
        onChange={usernameCheck.reset}
      />
      <Field id="email" label="Email" type="email" autoComplete="email" required />
      <Field
        id="password"
        label="Mot de passe"
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
        hint="8 caractères minimum."
      />
      <Field
        id="confirm"
        label="Confirmer le mot de passe"
        type="password"
        autoComplete="new-password"
        required
        error={passwordError}
      />
      <label className="flex items-start gap-2 text-sm text-muted-foreground">
        <input type="checkbox" name="terms" required className="mt-0.5 size-4 accent-primary" />
        <span>
          J&apos;ai {MIN_AGE} ans ou plus et j&apos;accepte les{" "}
          <Link href="/cgu" target="_blank" className="text-primary hover:underline">
            conditions d&apos;utilisation
          </Link>{" "}
          et la{" "}
          <Link href="/confidentialite" target="_blank" className="text-primary hover:underline">
            politique de confidentialité
          </Link>
          .
        </span>
      </label>
      <FormError message={error} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Création…" : "Créer mon compte"}
      </Button>
    </form>
  );
}
