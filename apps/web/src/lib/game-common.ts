import { GAMES, type GameKind } from "@ygo/shared";

/**
 * Jeu choisi dans l'en-tête (Yu-Gi-Oh! ou Magic Commander), mémorisé dans un cookie lu côté serveur
 * (`game-server.ts`) et côté navigateur (`game.ts`) : il adapte la page Jouer, les matchs en direct,
 * l'accueil et le classement.
 */
export const GAME_COOKIE = "game";
export const DEFAULT_GAME: GameKind = "YUGIOH";

export function parseGame(value: string | undefined | null): GameKind {
  return GAMES.find((g) => g === value) ?? DEFAULT_GAME;
}
