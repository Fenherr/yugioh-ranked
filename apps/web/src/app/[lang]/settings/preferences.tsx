"use client";

import { Volume2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { playSound, setSoundsEnabled, useSoundsEnabled } from "@/lib/sounds";
import { type Preference, setPreferenceAction } from "./actions";

/** Interrupteur d'une préférence du compte, enregistrée aussitôt (retour à l'état précédent en cas d'échec). */
export function PreferenceToggle({
  preference,
  initial,
  label,
  onText,
  offText,
}: {
  preference: Preference;
  initial: boolean;
  label: string;
  onText: string;
  offText: string;
}) {
  const t = useT();
  const [checked, setChecked] = useState(initial);
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-sm">{label}</span>
      <input
        type="checkbox"
        role="switch"
        className="size-5 shrink-0 accent-primary"
        checked={checked}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.checked;
          setChecked(next);
          startTransition(async () => {
            const result = await setPreferenceAction(preference, next);
            if (result.ok) toast.success(next ? onText : offText);
            else {
              setChecked(!next);
              toast.error(t("settings.notSaved"));
            }
          });
        }}
      />
    </label>
  );
}

/** Sons de notification : préférence propre à cet appareil (stockage local du navigateur). */
export function SoundToggle() {
  const t = useT();
  const enabled = useSoundsEnabled();
  return (
    <div className="flex flex-col gap-3">
      <label className="flex cursor-pointer items-center justify-between gap-4">
        <span className="text-sm">{t("settings.sounds.toggle")}</span>
        <input
          type="checkbox"
          role="switch"
          className="size-5 shrink-0 accent-primary"
          checked={enabled}
          onChange={(event) => setSoundsEnabled(event.target.checked)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {(["message", "challenge", "match"] as const).map((kind) => (
          <Button key={kind} variant="outline" size="sm" onClick={() => playSound(kind, { force: true })}>
            <Volume2 /> {t(`settings.sounds.${kind}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}
