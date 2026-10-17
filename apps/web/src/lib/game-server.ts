import "server-only";
import type { FormatId, GameKind } from "@ygo/shared";
import { cookies } from "next/headers";
import { FORMAT_COOKIE, GAME_COOKIE, parseFormat, parseGame } from "./game-common";

/** Jeu choisi dans l'en-tête, lu depuis le cookie (rendu dynamique : à appeler sous <Suspense>). */
export async function getGame(): Promise<GameKind> {
  return parseGame((await cookies()).get(GAME_COOKIE)?.value);
}

/** Jeu et format choisis dans l'en-tête (le format appartient toujours au jeu). */
export async function getGameAndFormat(): Promise<{ game: GameKind; format: FormatId }> {
  const jar = await cookies();
  const game = parseGame(jar.get(GAME_COOKIE)?.value);
  return { game, format: parseFormat(jar.get(FORMAT_COOKIE)?.value, game) };
}
