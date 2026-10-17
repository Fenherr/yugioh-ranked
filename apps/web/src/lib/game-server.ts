import "server-only";
import type { GameKind } from "@ygo/shared";
import { cookies } from "next/headers";
import { GAME_COOKIE, parseGame } from "./game-common";

/** Jeu choisi dans l'en-tête, lu depuis le cookie (rendu dynamique : à appeler sous <Suspense>). */
export async function getGame(): Promise<GameKind> {
  return parseGame((await cookies()).get(GAME_COOKIE)?.value);
}
