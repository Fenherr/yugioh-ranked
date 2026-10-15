import "server-only";
import { type Prisma, prisma } from "@ygo/db";
import { PLACEMENT_MATCHES } from "@ygo/shared";
import { connection } from "next/server";
import { cache } from "react";
import { LEADERBOARD_PAGE_SIZE } from "./stats";

/** Valeurs Glicko-2 de départ, remises à chaque nouvelle saison. */
const FRESH_RATING = { rating: 1500, ratingDeviation: 350, volatility: 0.06 } as const;

/** Saison en cours (la plus récente, non terminée). */
export const getCurrentSeason = cache(async () => {
  await connection();
  const season = await prisma.season.findFirst({ where: { endedAt: null }, orderBy: { number: "desc" } });
  // Filet de sécurité : la migration crée la saison 1.
  return season ?? prisma.season.create({ data: { number: 1 } });
});

/** Saisons terminées, de la plus récente à la plus ancienne. */
export async function getPastSeasons() {
  await connection();
  return prisma.season.findMany({ where: { endedAt: { not: null } }, orderBy: { number: "desc" } });
}

/** Classement final archivé d'une saison terminée. */
export async function getSeasonStandings(number: number, page: number) {
  await connection();
  const season = await prisma.season.findUnique({ where: { number } });
  if (!season?.endedAt) return null;
  const [total, rows] = await Promise.all([
    prisma.seasonStanding.count({ where: { seasonNumber: number } }),
    prisma.seasonStanding.findMany({
      where: { seasonNumber: number },
      orderBy: [{ rank: "asc" }, { rating: "desc" }],
      skip: (page - 1) * LEADERBOARD_PAGE_SIZE,
      take: LEADERBOARD_PAGE_SIZE,
      select: {
        rank: true,
        rating: true,
        wins: true,
        losses: true,
        user: { select: { username: true, displayUsername: true, image: true } },
      },
    }),
  ]);
  return {
    season,
    total,
    pages: Math.max(1, Math.ceil(total / LEADERBOARD_PAGE_SIZE)),
    rows: rows.map((r) => ({
      rank: r.rank,
      username: r.user.username,
      displayName: r.user.displayUsername ?? r.user.username ?? "Joueur supprimé",
      image: r.user.image,
      rating: Math.round(r.rating),
      wins: r.wins,
      losses: r.losses,
    })),
  };
}

/** Résultats d'un joueur lors des saisons passées. */
export async function getSeasonHistory(userId: string) {
  const rows = await prisma.seasonStanding.findMany({
    where: { userId },
    orderBy: { seasonNumber: "desc" },
    select: { seasonNumber: true, rank: true, rating: true, wins: true, losses: true },
  });
  return rows.map((r) => ({ ...r, rating: Math.round(r.rating) }));
}

/** Matchs classés encore ouverts, dont les litiges : ils bloquent ou sont annulés à la fin de la saison. */
export async function openRankedMatches() {
  return prisma.match.findMany({
    where: { ranked: true, status: { notIn: ["COMPLETED", "CANCELLED"] } },
    select: { id: true, status: true },
  });
}

/**
 * Effacement total du classement : tous les matchs classés (avec leurs journaux, chats, appels aux judges
 * et variations de cote), toutes les saisons archivées, et les cotes et statistiques de tous les joueurs.
 * Repart d'une saison 1. Les matchs non classés, les amis et les messages privés sont conservés.
 * Les matchs classés en cours doivent avoir été annulés avant (fin propre des minuteurs et des salles).
 */
export async function wipeRanked() {
  await prisma.$transaction((tx) => wipeRankedWith(tx));
}

/** Corps de `wipeRanked`, dans une transaction fournie (testé dans une transaction annulée). */
export async function wipeRankedWith(tx: Prisma.TransactionClient) {
  await tx.match.deleteMany({ where: { ranked: true } });
  await tx.season.deleteMany({});
  await tx.season.create({ data: { number: 1, startedAt: new Date() } });
  await tx.user.updateMany({
    data: { ...FRESH_RATING, matchesPlayed: 0, wins: 0, losses: 0, lastMatchAt: null, queueBanUntil: null },
  });
}

/**
 * Termine la saison en cours : archive le classement (joueurs classés, rang global comme sur la page
 * Classement), remet toutes les cotes et statistiques à zéro et ouvre la saison suivante.
 * Les matchs classés en cours doivent avoir été annulés avant (sinon leurs points compteraient dans la nouvelle saison).
 */
export async function endSeason() {
  const current = await getCurrentSeason();
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO season_standing (id, "seasonNumber", "userId", rank, rating, "matchesPlayed", wins, losses)
      SELECT gen_random_uuid()::text, ${current.number}, id, RANK() OVER (ORDER BY rating DESC), rating, "matchesPlayed", wins, losses
      FROM "user"
      WHERE "matchesPlayed" >= ${PLACEMENT_MATCHES} AND username IS NOT NULL
        AND (COALESCE(banned, false) = false OR "banExpires" < now())`;
    await tx.season.update({ where: { number: current.number }, data: { endedAt: now } });
    await tx.season.create({ data: { number: current.number + 1, startedAt: now } });
    await tx.user.updateMany({
      data: { ...FRESH_RATING, matchesPlayed: 0, wins: 0, losses: 0, lastMatchAt: null },
    });
  });
  return current.number + 1;
}
