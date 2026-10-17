// Cote d'un joueur dans un format (table player_rating) : valeurs de départ tant qu'il n'a pas joué ce format.

import type { Prisma } from "@ygo/db";
import type { FormatId } from "@ygo/shared";

export const FRESH_RATING = { rating: 1500, ratingDeviation: 350, volatility: 0.06, matchesPlayed: 0, wins: 0, losses: 0, lastMatchAt: null } as const;

type Db = Pick<Prisma.TransactionClient, "playerRating">;

/** Cote d'un joueur dans un format (sans la créer). */
export async function ratingIn(db: Db, userId: string, format: FormatId) {
  const row = await db.playerRating.findUnique({ where: { userId_format: { userId, format } } });
  return row ?? { userId, format, ...FRESH_RATING };
}

/** Cote affichée d'un joueur à partir des cotes chargées avec lui (`ratings: { select: { format, rating } }`). */
export function displayedRating(ratings: { format: FormatId; rating: number }[], format: FormatId) {
  return Math.round(ratings.find((r) => r.format === format)?.rating ?? FRESH_RATING.rating);
}
