"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { useUsernameCheck } from "@/lib/use-username-check";
import { USERNAME_MAX, USERNAME_MIN } from "@/lib/username";

export function OnboardingForm() {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usernameCheck = useUsernameCheck();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const username = String(new FormData(event.currentTarget).get("username")).trim();
    if (!(await usernameCheck.check(username))) return;

    setPending(true);
    setError(null);
    const { error } = await authClient.updateUser({ username, displayUsername: username });
    if (error) {
      setPending(false);
      setError(authErrorMessage(error));
      return;
    }
    router.push("/play");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field
        id="username"
        label={t("auth.username")}
        autoComplete="username"
        autoFocus
        required
        minLength={USERNAME_MIN}
        maxLength={USERNAME_MAX}
        hint={t("username.hint", { min: USERNAME_MIN, max: USERNAME_MAX })}
        error={usernameCheck.error}
        onChange={usernameCheck.reset}
      />
      <FormError message={error} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? t("common.saving") : t("common.validate")}
      </Button>
    </form>
  );
}
