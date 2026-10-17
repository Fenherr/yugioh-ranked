"use client";

import { GAME_FORMATS, GAMES, type FormatId, type GameKind } from "@ygo/shared";
import { Layers } from "lucide-react";
import { useT } from "@/i18n/client";
import { useFormat, useGame, useSelectGame } from "@/lib/game";

/** Choix du jeu (Yu-Gi-Oh! / Magic) et de son format dans l'en-tête, mémorisés dans des cookies. */
export function GameSwitcher() {
  const t = useT();
  const game = useGame();
  const format = useFormat();
  const { setGame, setFormat } = useSelectGame();
  const select = "h-8 rounded-md border bg-background px-1.5 text-sm text-foreground";
  return (
    <div className="flex items-center gap-1.5 text-sm">
      <Layers className="size-4 text-primary max-sm:hidden" aria-hidden />
      <select value={game} onChange={(event) => setGame(event.target.value as GameKind)} aria-label={t("games.choose")} className={select}>
        {GAMES.map((g) => (
          <option key={g} value={g}>
            {t(`games.${g}`)}
          </option>
        ))}
      </select>
      <select value={format} onChange={(event) => setFormat(event.target.value as FormatId)} aria-label={t("formats.choose")} className={select}>
        {GAME_FORMATS[game].map((f) => (
          <option key={f} value={f}>
            {t(`formats.${f}`)}
          </option>
        ))}
      </select>
    </div>
  );
}
