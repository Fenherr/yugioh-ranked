"use client";

import { type FormatId, GAME_FORMATS, type GameKind } from "@ygo/shared";
import { useRouter } from "next/navigation";
import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_GAME, FORMAT_COOKIE, GAME_COOKIE, parseFormat, parseGame } from "./game-common";

const listeners = new Set<() => void>();

function readCookie(name: string) {
  return document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))?.[1];
}
const writeCookie = (name: string, value: string) => {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
};

const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
};

export function useGame(): GameKind {
  return useSyncExternalStore(subscribe, () => parseGame(readCookie(GAME_COOKIE)), () => DEFAULT_GAME);
}

export function useFormat(): FormatId {
  return useSyncExternalStore(
    subscribe,
    () => parseFormat(readCookie(FORMAT_COOKIE), parseGame(readCookie(GAME_COOKIE))),
    () => GAME_FORMATS[DEFAULT_GAME][0],
  );
}

/** Change de jeu (le format repasse à celui par défaut du jeu) ou de format, puis rafraîchit les données serveur. */
export function useSelectGame() {
  const router = useRouter();
  const notify = useCallback(() => {
    listeners.forEach((listener) => listener());
    router.refresh();
  }, [router]);
  const setGame = useCallback(
    (game: GameKind) => {
      writeCookie(GAME_COOKIE, game);
      writeCookie(FORMAT_COOKIE, GAME_FORMATS[game][0]);
      notify();
    },
    [notify],
  );
  const setFormat = useCallback(
    (format: FormatId) => {
      writeCookie(FORMAT_COOKIE, format);
      notify();
    },
    [notify],
  );
  return { setGame, setFormat };
}
