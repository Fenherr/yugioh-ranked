"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useT } from "@/i18n/client";
import { setAllowSpectatorsAction } from "./actions";

export function SpectatorToggle({ initial }: { initial: boolean }) {
  const t = useT();
  const [allowed, setAllowed] = useState(initial);
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-sm">{t("settings.spectators.toggle")}</span>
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
            if (result.ok) toast.success(next ? t("settings.spectators.on") : t("settings.spectators.off"));
            else {
              setAllowed(!next);
              toast.error(t("settings.notSaved"));
            }
          });
        }}
      />
    </label>
  );
}
