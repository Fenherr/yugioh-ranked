"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { authClient, useSession } from "@/lib/auth-client";
import { useT } from "@/i18n/client";
import { authErrorMessage } from "@/lib/auth-errors";
import { useUsernameCheck } from "@/lib/use-username-check";
import { USERNAME_CHANGE_COOLDOWN_DAYS, USERNAME_MAX, USERNAME_MIN } from "@/lib/username";
import { changeUsernameAction, setPasswordAction } from "./actions";

/** Changement de pseudo (vérifié côté serveur : mots interdits, disponibilité, une fois tous les 30 jours). */
export function UsernameForm({ current, nextChange }: { current: string; nextChange: string | null }) {
  const t = useT();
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
        label={t("auth.username")}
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
            ? t("settings.username.next", { date: nextChange })
            : `${t("username.hint", { min: USERNAME_MIN, max: USERNAME_MAX })} ${t("settings.username.rule", { days: USERNAME_CHANGE_COOLDOWN_DAYS })}`
        }
      />
      <Button type="submit" className="self-start" disabled={pending || locked || value.trim() === current}>
        {t("settings.username.submit")}
      </Button>
    </form>
  );
}

/** Changement de mot de passe ; un compte Discord / Google peut en définir un. */
export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const t = useT();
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
        if (next !== String(data.get("confirm-password") ?? "")) return setError(t("auth.passwordMismatch"));
        if (next.length < 8) return setError(t("authErrors.PASSWORD_TOO_SHORT"));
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
            toast.success(t("settings.password.changed"));
          }
          form.reset();
        });
      }}
    >
      {hasPassword && (
        <Field id="current-password" label={t("settings.password.current")} type="password" autoComplete="current-password" required />
      )}
      <Field
        id="new-password"
        label={hasPassword ? t("auth.newPassword") : t("auth.password")}
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
        hint={t("auth.passwordHint")}
      />
      <Field id="confirm-password" label={t("auth.confirmPassword")} type="password" autoComplete="new-password" required error={error} />
      <Button type="submit" className="self-start" disabled={pending}>
        {hasPassword ? t("settings.password.change") : t("settings.password.define")}
      </Button>
    </form>
  );
}
