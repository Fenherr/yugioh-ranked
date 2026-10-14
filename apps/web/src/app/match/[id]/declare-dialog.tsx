"use client";

import type { PublicPlayer, Score } from "@ygo/shared";
import { Ban, Trophy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Payload = { claim: "WIN"; score: Score; diceWinnerId: string } | { claim: "NO_WINNER"; diceWinnerId: string };

export function DeclareDialog({
  me,
  opponent,
  mode,
  defaultScore = null,
  onSubmit,
  disabled,
}: {
  me: PublicPlayer;
  opponent: PublicPlayer;
  mode: "WIN" | "NO_WINNER";
  /** Pré-rempli avec le score saisi pendant le match. */
  defaultScore?: Score | null;
  onSubmit: (payload: Payload) => Promise<boolean>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState<Score | null>(defaultScore);
  const [diceWinnerId, setDiceWinnerId] = useState<string | null>(null);
  const valid = diceWinnerId !== null && (mode === "NO_WINNER" || score !== null);

  async function submit() {
    if (!valid) return;
    const payload: Payload =
      mode === "WIN" ? { claim: "WIN", score: score!, diceWinnerId: diceWinnerId! } : { claim: "NO_WINNER", diceWinnerId: diceWinnerId! };
    if (await onSubmit(payload)) setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setScore(defaultScore);
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={<Button size="lg" variant={mode === "WIN" ? "default" : "outline"} disabled={disabled} />}
      >
        {mode === "WIN" ? <Trophy /> : <Ban />}
        {mode === "WIN" ? "Déclarer ma victoire" : "Aucun vainqueur"}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === "WIN" ? "Déclarer ma victoire" : "Aucun vainqueur"}</DialogTitle>
          <DialogDescription>
            {mode === "WIN"
              ? "Votre adversaire devra confirmer ce résultat."
              : "Les deux joueurs perdront des points. Votre adversaire devra confirmer."}
          </DialogDescription>
        </DialogHeader>

        {mode === "WIN" && (
          <Choice
            label="Score final"
            options={[
              { value: "2-0", label: "2 - 0" },
              { value: "2-1", label: "2 - 1" },
            ]}
            value={score}
            onChange={(v) => setScore(v as Score)}
          />
        )}
        <Choice
          label="Qui a gagné le lancer de dé ?"
          options={[
            { value: me.id, label: "Moi" },
            { value: opponent.id, label: opponent.username },
          ]}
          value={diceWinnerId}
          onChange={setDiceWinnerId}
        />

        <DialogFooter>
          <Button onClick={submit} disabled={!valid || disabled}>
            Valider
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Choice({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string | null;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "truncate rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted",
              value === option.value && "border-primary bg-primary/10 text-primary",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
