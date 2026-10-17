"use client";

import type { GameKind } from "@ygo/shared";
import { useRouter } from "next/navigation";
import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_GAME, GAME_COOKIE, parseGame } from "./game-common";

const listeners = new Set<() => void>();

function readCookie() {
  const match = document.cookie.match(new RegExp(`(?:^|; )${GAME_COOKIE}=([^;]*)`));
  return parseGame(match?.[1]);
}

export function useGame() {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    readCookie,
    () => DEFAULT_GAME,
  );
}

/** Change le jeu choisi : cookie d'un an, puis rafraîchissement des données serveur de la page. */
export function useSetGame() {
  const router = useRouter();
  return useCallback(
    (game: GameKind) => {
      document.cookie = `${GAME_COOKIE}=${game}; path=/; max-age=31536000; samesite=lax`;
      listeners.forEach((listener) => listener());
      router.refresh();
    },
    [router],
  );
}
