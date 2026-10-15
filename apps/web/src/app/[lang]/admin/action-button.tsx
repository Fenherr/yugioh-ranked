"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "./actions";

/** Bouton qui exécute une Server Action (avec confirmation optionnelle) et affiche son résultat. */
export function ActionButton({
  action,
  label,
  confirm,
  variant = "outline",
  size = "sm",
}: {
  action: () => Promise<ActionResult>;
  label: React.ReactNode;
  confirm?: string;
  variant?: "default" | "outline" | "destructive" | "secondary";
  size?: "sm" | "default" | "lg";
}) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant={variant}
      size={size}
      disabled={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        startTransition(async () => {
          const result = await action();
          if (result.ok) toast.success(result.message);
          else toast.error(result.message);
        });
      }}
    >
      {label}
    </Button>
  );
}

const DURATIONS = [
  { value: "1d", label: "1 jour" },
  { value: "7d", label: "7 jours" },
  { value: "30d", label: "30 jours" },
  { value: "permanent", label: "Définitive" },
];

/** Formulaire de suspension d'un joueur (durée + motif). */
export function BanForm({ ban }: { ban: (duration: string, reason: string) => Promise<ActionResult> }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
        Suspendre
      </Button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await ban(String(form.get("duration")), String(form.get("reason") ?? ""));
          if (result.ok) {
            toast.success(result.message);
            setOpen(false);
          } else toast.error(result.message);
        });
      }}
    >
      <select name="duration" aria-label="Durée de la suspension" className="h-7 rounded-md border bg-background px-2 text-xs" defaultValue="7d">
        {DURATIONS.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </select>
      <input
        name="reason"
        aria-label="Motif"
        placeholder="Motif"
        maxLength={200}
        className="h-7 w-40 rounded-md border bg-background px-2 text-xs"
      />
      <Button type="submit" variant="destructive" size="sm" disabled={pending}>
        Confirmer
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
        Annuler
      </Button>
    </form>
  );
}
