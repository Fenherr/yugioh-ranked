// Jeux proposés sur le site et règles de base de chacun.

/** Jeux de cartes du site (chacun a ses formats : voir `formats.ts`). */
export type GameKind = "YUGIOH" | "MAGIC";
export const GAMES: readonly GameKind[] = ["YUGIOH", "MAGIC"];

/** Nombre de joueurs d'une partie de Commander. */
export type CommanderPlayerCount = 2 | 3 | 4;
export const COMMANDER_PLAYER_COUNTS: readonly CommanderPlayerCount[] = [2, 3, 4];

/**
 * Règles de Commander selon le nombre de joueurs (choix de l'utilisateur) :
 * - à 2 : 20 points de vie (comme en Duel Commander), en gardant les 21 dégâts de commandant ;
 * - à 3 ou 4 : 40 points de vie (règles officielles du Commander multijoueur).
 * Dans tous les cas, 21 blessures de combat d'un même commandant ou 10 marqueurs poison font perdre.
 */
export function commanderRules(playerCount: number) {
  return {
    startingLife: playerCount === 2 ? 20 : 40,
    commanderDamageLimit: 21,
    poisonLimit: 10,
  } as const;
}

export function isCommanderPlayerCount(value: unknown): value is CommanderPlayerCount {
  return value === 2 || value === 3 || value === 4;
}
