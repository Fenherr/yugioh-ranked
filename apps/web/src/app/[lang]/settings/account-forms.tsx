"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Field } from "@/components/auth/field";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { authClient, useSession } from "@/lib/auth-client";
import { useT } from "@/i18n/client";
import { authErrorMessage } from "@/lib/auth-errors";
import { useUsernameCheck } from "@/lib/use-username-check";
import { USERNAME_CHANGE_COOLDOWN_DAYS, USERNAME_MAX, USERNAME_MIN } from "@/lib/username";
import { changeUsernameAction, removeAvatarAction, setPasswordAction, uploadAvatarAction } from "./actions";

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

const AVATAR_SIZE = 256;

/** Recadre l'image au centre en carré de 256 px et la compresse (WebP, ou JPEG si le navigateur ne sait pas). */
async function squareAvatar(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext("2d")!;
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  const webp = await encode("image/webp");
  if (webp?.type === "image/webp") return webp;
  const jpeg = await encode("image/jpeg");
  if (!jpeg) throw new Error("encodage impossible");
  return jpeg;
}

/** Photo de profil : envoi (recadrée et compressée ici), ou retrait. */
export function AvatarForm({ image, name }: { image: string | null; name: string }) {
  const t = useT();
  const router = useRouter();
  const { refetch } = useSession();
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  function after(result: { ok: boolean; message: string }) {
    if (!result.ok) return void toast.error(result.message);
    toast.success(result.message);
    void refetch(); // en-tête
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar className="size-20">
        {image && <AvatarImage src={image} alt="" />}
        <AvatarFallback className="text-xl">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => inputRef.current?.click()} disabled={pending}>
            <ImageUp /> {t("settings.avatar.choose")}
          </Button>
          {image && (
            <Button variant="outline" disabled={pending} onClick={() => startTransition(async () => after(await removeAvatarAction()))}>
              <Trash2 /> {t("settings.avatar.remove")}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("settings.avatar.hint")}</p>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        aria-label={t("settings.avatar.choose")}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          startTransition(async () => {
            let blob: Blob;
            try {
              blob = await squareAvatar(file);
            } catch {
              return void toast.error(t("settings.avatar.invalid"));
            }
            const form = new FormData();
            form.set("avatar", blob, "avatar");
            after(await uploadAvatarAction(form));
          });
        }}
      />
    </div>
  );
}
