"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { rich } from "@/i18n/rich";
import { signOut } from "@/lib/auth-client";
import { deleteAccountAction } from "./actions";

export function DeleteAccount({ username }: { username: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  if (!open) {
    return (
      <Button variant="destructive" onClick={() => setOpen(true)}>
        <Trash2 /> {t("settings.delete.title")}
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await deleteAccountAction(confirmation);
          if (!result.ok) return void toast.error(result.message);
          toast.success(result.message);
          // La session est déjà supprimée côté serveur : on vide aussi l'état de connexion du navigateur.
          await signOut().catch(() => {});
          router.replace("/");
          router.refresh();
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        {rich(t("settings.delete.confirm", { name: "<b>x</b>" }), { b: () => <strong>{username}</strong> })}
        <input
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          aria-label={t("settings.delete.confirmLabel")}
          autoComplete="off"
          className="h-9 rounded-md border bg-background px-3"
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={pending || confirmation.trim().toLowerCase() !== username}>
          {t("settings.delete.submit")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
