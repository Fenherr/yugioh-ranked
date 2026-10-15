"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { authClient, useSession } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { useUsernameCheck } from "@/lib/use-username-check";
import { USERNAME_HINT, USERNAME_MAX, USERNAME_MIN } from "@/lib/username";
import { changeUsernameAction, setPasswordAction } from "./actions";

/** Changement de pseudo (vérifié côté serveur : mots interdits, disponibilité, une fois tous les 30 jours). */
export function UsernameForm({ current, nextChange }: { current: string; nextChange: string | null }) {
  const router = useRouter();
  const { refetch } = useSession();
  const check = useUsernameCheck();
  const [value, setValue] = useState(current);
  const [pending, startTransition] = useTransition();
  const caseOnly = value.trim().toLowerCase() === current.toLowerCase();
  const locked = nextChange !== null && !caseOnly;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const wanted = value.trim();
        startTransition(async () => {
          if (!caseOnly && !(await check.check(wanted))) return;
          const result = await changeUsernameAction(wanted);
          if (!result.ok) return void toast.error(result.message);
          toast.success(result.message);
          await refetch(); // en-tête et menus
          router.refresh();
        });
      }}
    >
      <Field
        id="new-username"
        label="Pseudo"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          check.reset();
        }}
        minLength={USERNAME_MIN}
        maxLength={USERNAME_MAX}
        autoComplete="username"
        error={check.error}
        hint={
          nextChange
            ? `Prochain changement possible le ${nextChange} (les majuscules restent modifiables).`
            : `${USERNAME_HINT} Un changement tous les 30 jours ; votre ancien pseudo redevient libre.`
        }
      />
      <Button type="submit" className="self-start" disabled={pending || locked || value.trim() === current}>
        Changer de pseudo
      </Button>
    </form>
  );
}

/** Changement de mot de passe ; un compte Discord / Google peut en définir un. */
export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const current = String(data.get("current-password") ?? "");
        const next = String(data.get("new-password") ?? "");
        if (next !== String(data.get("confirm-password") ?? "")) return setError("Les deux mots de passe ne correspondent pas.");
        if (next.length < 8) return setError("Mot de passe trop court (8 caractères minimum).");
        setError(null);
        startTransition(async () => {
          if (!hasPassword) {
            const result = await setPasswordAction(next);
            if (!result.ok) return void toast.error(result.message);
            toast.success(result.message);
          } else {
            const { error: changeError } = await authClient.changePassword({
              currentPassword: current,
              newPassword: next,
              revokeOtherSessions: true,
            });
            if (changeError) return void setError(authErrorMessage(changeError));
            toast.success("Mot de passe modifié. Vos autres appareils ont été déconnectés.");
          }
          form.reset();
        });
      }}
    >
      {hasPassword && (
        <Field id="current-password" label="Mot de passe actuel" type="password" autoComplete="current-password" required />
      )}
      <Field
        id="new-password"
        label={hasPassword ? "Nouveau mot de passe" : "Mot de passe"}
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
        hint="8 caractères minimum."
      />
      <Field id="confirm-password" label="Confirmer le mot de passe" type="password" autoComplete="new-password" required error={error} />
      <Button type="submit" className="self-start" disabled={pending}>
        {hasPassword ? "Changer le mot de passe" : "Définir un mot de passe"}
      </Button>
    </form>
  );
}
