"use client";

import { RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RESET_SEASON_CONFIRMATION as RESET_CONFIRMATION } from "@/lib/site";
import { resetSeasonAction } from "./actions";

/** Fin de saison : confirmation par saisie d'une phrase, l'opération étant irréversible. */
export function ResetSeason() {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button variant="destructive" onClick={() => setOpen(true)}>
        <RotateCcw /> Terminer la saison et réinitialiser le classement
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await resetSeasonAction(confirmation);
          if (!result.ok) return void toast.error(result.message);
          toast.success(result.message);
          setOpen(false);
          setConfirmation("");
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        Pour confirmer, tapez <strong>{RESET_CONFIRMATION}</strong> :
        <input
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          aria-label="Phrase de confirmation"
          autoComplete="off"
          className="h-9 rounded-md border bg-background px-3"
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={pending || confirmation.trim().toUpperCase() !== RESET_CONFIRMATION}>
          Terminer la saison
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
