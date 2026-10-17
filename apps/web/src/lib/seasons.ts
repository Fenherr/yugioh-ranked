import "server-only";
import { type Prisma, prisma } from "@ygo/db";
import { type DuelFormatId, PLACEMENT_MATCHES } from "@ygo/shared";
import { connection } from "next/server";
import { cache } from "react";
import { LEADERBOARD_PAGE_SIZE } from "./stats";

// Saisons indépendantes par format classé : chacune a son classement, ses archives et sa remise à zéro.

/** Saison en cours d'un format (la plus récente, non terminée). */
export const getCurrentSeason = cache(async (format: DuelFormatId = "YGO_STANDARD") => {
  await connection();
  const season = await prisma.season.findFirst({ where: { format, endedAt: null }, orderBy: { number: "desc" } });
  // Filet de sécurité : la migration crée la saison 1 de chaque format.
  return season ?? prisma.season.create({ data: { format, number: 1 } });
});

/** Saisons terminées d'un format, de la plus récente à la plus ancienne. */
export async function getPastSeasons(format: DuelFormatId = "YGO_STANDARD") {
  await connection();
  return prisma.season.findMany({ where: { format, endedAt: { not: null } }, orderBy: { number: "desc" } });
}

/** Classement final archivé d'une saison terminée. */
export async function getSeasonStandings(format: DuelFormatId, number: number, page: number) {
  await connection();
  const season = await prisma.season.findUnique({ where: { format_number: { format, number } } });
  if (!season?.endedAt) return null;
  const where = { format, seasonNumber: number };
  const [total, rows] = await Promise.all([
    prisma.seasonStanding.count({ where }),
    prisma.seasonStanding.findMany({
      where,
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

/** Résultats d'un joueur lors des saisons passées d'un format. */
export async function getSeasonHistory(userId: string, format: DuelFormatId = "YGO_STANDARD") {
  const rows = await prisma.seasonStanding.findMany({
    where: { userId, format },
    orderBy: { seasonNumber: "desc" },
    select: { seasonNumber: true, rank: true, rating: true, wins: true, losses: true },
  });
  return rows.map((r) => ({ ...r, rating: Math.round(r.rating) }));
}

/** Matchs classés d'un format encore ouverts, dont les litiges : ils sont annulés à la fin de la saison. */
export async function openRankedMatches(format: DuelFormatId) {
  return prisma.match.findMany({
    where: { ranked: true, format, status: { notIn: ["COMPLETED", "CANCELLED"] } },
    select: { id: true, status: true },
  });
}

/**
 * Effacement total du classement d'un format : ses matchs classés (avec leurs journaux, chats, appels aux judges
 * et variations de cote), ses saisons archivées et les cotes de tous les joueurs dans ce format.
 * Repart d'une saison 1. Les autres formats, les matchs non classés, les amis et les messages privés sont conservés.
 * Les matchs classés en cours doivent avoir été annulés avant (fin propre des minuteurs et des salles).
 */
export async function wipeRanked(format: DuelFormatId) {
  await prisma.$transaction((tx) => wipeRankedWith(tx, format));
}

/** Corps de `wipeRanked`, dans une transaction fournie (testé dans une transaction annulée). */
export async function wipeRankedWith(tx: Prisma.TransactionClient, format: DuelFormatId) {
  await tx.match.deleteMany({ where: { ranked: true, format } });
  await tx.season.deleteMany({ where: { format } });
  await tx.season.create({ data: { format, number: 1, startedAt: new Date() } });
  await tx.playerRating.deleteMany({ where: { format } });
}

/**
 * Termine la saison en cours d'un format : archive son classement (joueurs classés, rang comme sur la page
 * Classement), remet les cotes du format à zéro et ouvre la saison suivante.
 * Les matchs classés en cours doivent avoir été annulés avant (sinon leurs points compteraient dans la nouvelle saison).
 */
export async function endSeason(format: DuelFormatId) {
  const current = await getCurrentSeason(format);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO season_standing (id, format, "seasonNumber", "userId", rank, rating, "matchesPlayed", wins, losses)
      SELECT gen_random_uuid()::text, r.format, ${current.number}, r."userId", RANK() OVER (ORDER BY r.rating DESC),
             r.rating, r."matchesPlayed", r.wins, r.losses
      FROM player_rating r JOIN "user" u ON u.id = r."userId"
      WHERE r.format = ${format}::"MatchFormat" AND r."matchesPlayed" >= ${PLACEMENT_MATCHES} AND u.username IS NOT NULL
        AND (COALESCE(u.banned, false) = false OR u."banExpires" < now())`;
    await tx.season.update({ where: { format_number: { format, number: current.number } }, data: { endedAt: now } });
    await tx.season.create({ data: { format, number: current.number + 1, startedAt: now } });
    await tx.playerRating.deleteMany({ where: { format } });
  });
  return current.number + 1;
}
