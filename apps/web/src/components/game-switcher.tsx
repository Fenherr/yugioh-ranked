"use client";

import { GAMES, type GameKind } from "@ygo/shared";
import { Layers } from "lucide-react";
import { useT } from "@/i18n/client";
import { useGame, useSetGame } from "@/lib/game";

/** Choix du jeu (Yu-Gi-Oh! / Magic Commander) dans l'en-tête, mémorisé dans un cookie. */
export function GameSwitcher() {
  const t = useT();
  const game = useGame();
  const setGame = useSetGame();
  return (
    <label className="flex items-center gap-1.5 text-sm">
      <Layers className="size-4 text-primary" aria-hidden />
      <span className="sr-only">{t("games.choose")}</span>
      <select
        value={game}
        onChange={(event) => setGame(event.target.value as GameKind)}
        aria-label={t("games.choose")}
        className="h-8 rounded-md border bg-background px-1.5 text-sm text-foreground"
      >
        {GAMES.map((g) => (
          <option key={g} value={g}>
            {t(`games.${g}`)}
          </option>
        ))}
      </select>
    </label>
  );
}
