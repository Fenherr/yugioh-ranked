"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";

export function ResetPasswordForm() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!token || params.get("error")) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("auth.reset.invalid")}{" "}
        <Link href="/forgot-password" className="text-primary hover:underline">
          {t("auth.reset.newLink")}
        </Link>
      </p>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("password"));
    if (newPassword !== form.get("confirm")) {
      setError(t("auth.passwordMismatch"));
      return;
    }
    setPending(true);
    setError(null);
    const { error } = await authClient.resetPassword({ newPassword, token: token! });
    setPending(false);
    if (error) {
      setError(authErrorMessage(error));
      return;
    }
    toast.success(t("auth.reset.done"));
    router.push("/login");
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field id="password" label={t("auth.newPassword")} type="password" autoComplete="new-password" minLength={8} required />
      <Field id="confirm" label={t("auth.confirmPassword")} type="password" autoComplete="new-password" required />
      <FormError message={error} />
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? t("common.saving") : t("common.save")}
      </Button>
    </form>
  );
}
