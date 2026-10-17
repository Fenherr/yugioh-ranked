"use client";

import type { DuelFormatId } from "@ygo/shared";
import { RotateCcw, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RESET_SEASON_CONFIRMATION, WIPE_RANKED_CONFIRMATION } from "@/lib/site";
import { type ActionResult, resetSeasonAction, wipeRankedAction } from "./actions";

/** Fin de saison d'un format : confirmation par saisie d'une phrase, l'opération étant irréversible. */
export function ResetSeason({ format }: { format: DuelFormatId }) {
  return (
    <PhraseConfirmed
      icon={<RotateCcw />}
      label="Terminer la saison et réinitialiser le classement"
      submitLabel="Terminer la saison"
      phrase={RESET_SEASON_CONFIRMATION}
      action={(confirmation) => resetSeasonAction(format, confirmation)}
    />
  );
}

/** Effacement total du classement d'un format (matchs classés compris). */
export function WipeRanked({ format }: { format: DuelFormatId }) {
  return (
    <PhraseConfirmed
      icon={<Trash2 />}
      label="Effacer complètement le classement"
      submitLabel="Tout effacer"
      phrase={WIPE_RANKED_CONFIRMATION}
      action={(confirmation) => wipeRankedAction(format, confirmation)}
    />
  );
}

function PhraseConfirmed({
  icon,
  label,
  submitLabel,
  phrase,
  action,
}: {
  icon: React.ReactNode;
  label: string;
  submitLabel: string;
  phrase: string;
  action: (confirmation: string) => Promise<ActionResult>;
}) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button variant="destructive" onClick={() => setOpen(true)}>
        {icon} {label}
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await action(confirmation);
          if (!result.ok) return void toast.error(result.message);
          toast.success(result.message);
          setOpen(false);
          setConfirmation("");
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        <span>
          Pour confirmer, tapez <strong>{phrase}</strong> :
        </span>
        <input
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          aria-label="Phrase de confirmation"
          autoComplete="off"
          className="h-9 rounded-md border bg-background px-3"
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={pending || confirmation.trim().toUpperCase() !== phrase}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
