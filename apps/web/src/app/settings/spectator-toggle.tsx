"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setAllowSpectatorsAction } from "./actions";

export function SpectatorToggle({ initial }: { initial: boolean }) {
  const [allowed, setAllowed] = useState(initial);
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-sm">Autoriser les spectateurs à regarder mes matchs</span>
      <input
        type="checkbox"
        role="switch"
        className="size-5 accent-primary"
        checked={allowed}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.checked;
          setAllowed(next);
          startTransition(async () => {
            const result = await setAllowSpectatorsAction(next);
            if (result.ok) toast.success(next ? "Spectateurs autorisés." : "Vos prochains matchs ne seront plus visibles.");
            else {
              setAllowed(!next);
              toast.error("Réglage non enregistré.");
            }
          });
        }}
      />
    </label>
  );
}
