import { FORMATS, type FormatId, GAME_FORMATS, GAMES, type GameKind, isFormat } from "@ygo/shared";

/**
 * Jeu et format choisis dans l'en-tête, mémorisés dans deux cookies lus côté serveur (`game-server.ts`)
 * et côté navigateur (`game.ts`) : ils adaptent la page Jouer, les matchs en direct, l'accueil, le classement,
 * la banlist et le format des défis entre amis.
 */
export const GAME_COOKIE = "game";
export const FORMAT_COOKIE = "format";
export const DEFAULT_GAME: GameKind = "YUGIOH";

export function parseGame(value: string | undefined | null): GameKind {
  // Ancienne valeur (avant les formats) : Magic n'avait que le Commander.
  if (value === "MTG_COMMANDER") return "MAGIC";
  return GAMES.find((g) => g === value) ?? DEFAULT_GAME;
}

/** Format choisi, s'il appartient au jeu choisi ; sinon le format par défaut du jeu. */
export function parseFormat(value: string | undefined | null, game: GameKind): FormatId {
  return isFormat(value) && FORMATS[value].game === game ? value : GAME_FORMATS[game][0];
}
