import "server-only";
import { prisma } from "@ygo/db";
import { type GameKind, PLACEMENT_MATCHES, TIERS, type TierName, tierFor } from "@ygo/shared";
import { connection } from "next/server";
import { cache } from "react";

export const LEADERBOARD_PAGE_SIZE = 50;
export const HISTORY_PAGE_SIZE = 20;

// Joueur non suspendu : jamais suspendu (`banned` faux ou NULL — un simple NOT(banned = true)
// exclurait les NULL en SQL) ou suspension expirée.
const notBanned = () => ({ OR: [{ banned: false }, { banned: null }, { banExpires: { lt: new Date() } }] });

export type LeaderboardRow = {
  rank: number;
  username: string;
  displayName: string;
  image: string | null;
  rating: number;
  wins: number;
  losses: number;
  tier: TierName;
};

/** Bornes de cote d'un palier (min inclus, max exclu). */
function tierBounds(tier: TierName) {
  const index = TIERS.findIndex((t) => t.name === tier);
  if (index === -1) return null;
  return { min: TIERS[index].min, max: TIERS[index + 1]?.min ?? Infinity };
}

/**
 * Classement des joueurs ayant terminé leurs matchs de placement. Le rang est global
 * (il ne change pas quand on filtre par palier).
 */
export async function getLeaderboard(page: number, tier: TierName | null) {
  await connection(); // dépend de l'heure (suspensions expirées) : rendu à la requête
  const bounds = tier ? tierBounds(tier) : null;
  const min = bounds && Number.isFinite(bounds.min) ? bounds.min : -1e9;
  const max = bounds && Number.isFinite(bounds.max) ? bounds.max : 1e9;
  const offset = (page - 1) * LEADERBOARD_PAGE_SIZE;

  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<
      { rank: bigint; username: string; displayUsername: string | null; image: string | null; rating: number; wins: number; losses: number; matchesPlayed: number }[]
    >`
      SELECT * FROM (
        SELECT username, "displayUsername", image, rating, wins, losses, "matchesPlayed",
               RANK() OVER (ORDER BY rating DESC) AS rank
        FROM "user"
        WHERE "matchesPlayed" >= ${PLACEMENT_MATCHES} AND username IS NOT NULL
          AND (COALESCE(banned, false) = false OR "banExpires" < now())
      ) ranked
      WHERE rating >= ${min} AND rating < ${max}
      ORDER BY rank, username
      LIMIT ${LEADERBOARD_PAGE_SIZE} OFFSET ${offset}`,
    prisma.user.count({
      where: {
        matchesPlayed: { gte: PLACEMENT_MATCHES },
        username: { not: null },
        ...notBanned(),
        rating: { gte: min, lt: max },
      },
    }),
  ]);

  return {
    total: totals,
    pages: Math.max(1, Math.ceil(totals / LEADERBOARD_PAGE_SIZE)),
    rows: rows.map(
      (r): LeaderboardRow => ({
        rank: Number(r.rank),
        username: r.username,
        displayName: r.displayUsername ?? r.username,
        image: r.image,
        rating: Math.round(r.rating),
        wins: r.wins,
        losses: r.losses,
        tier: tierFor(r.rating, r.matchesPlayed),
      }),
    ),
  };
}

/** Rang global d'un joueur (null s'il est encore en placement). */
export async function getRank(user: { rating: number; matchesPlayed: number }) {
  if (user.matchesPlayed < PLACEMENT_MATCHES) return null;
  await connection();
  const above = await prisma.user.count({
    where: { matchesPlayed: { gte: PLACEMENT_MATCHES }, ...notBanned(), rating: { gt: user.rating } },
  });
  return above + 1;
}

/** Profil public d'un joueur (mémorisé le temps d'une requête : titre de page + contenu). */
export const getProfile = cache(async (username: string) => {
  await connection();
  const user = await prisma.user.findUnique({
    where: { username: username.toLowerCase() },
    select: {
      id: true,
      username: true,
      displayUsername: true,
      image: true,
      rating: true,
      ratingDeviation: true,
      matchesPlayed: true,
      wins: true,
      losses: true,
      createdAt: true,
      banned: true,
      banExpires: true,
      profilePrivate: true,
    },
  });
  if (!user?.username) return null;
  return {
    ...user,
    username: user.username,
    displayName: user.displayUsername ?? user.username,
    tier: tierFor(user.rating, user.matchesPlayed),
    suspended: Boolean(user.banned) && (!user.banExpires || user.banExpires > new Date()),
    rank: await getRank(user),
  };
});

export type Profile = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

export type DiceStats = {
  /** Matchs gagnés / joués quand le joueur a gagné le dé. */
  diceWon: { wins: number; played: number };
  diceLost: { wins: number; played: number };
  doubleLosses: number;
};

/** Statistiques calculées sur les matchs classés terminés (avec vainqueur) où le dé a été renseigné. */
export async function getDiceStats(userId: string): Promise<DiceStats> {
  const matches = await prisma.match.findMany({
    where: { status: "COMPLETED", ranked: true, OR: [{ player1Id: userId }, { player2Id: userId }] },
    select: { player1Id: true, outcome: true, diceWinnerId: true },
  });
  const stats: DiceStats = { diceWon: { wins: 0, played: 0 }, diceLost: { wins: 0, played: 0 }, doubleLosses: 0 };
  for (const match of matches) {
    if (match.outcome === "DOUBLE_LOSS") {
      stats.doubleLosses += 1;
      continue;
    }
    if (!match.diceWinnerId || !match.outcome) continue;
    const won = (match.outcome === "P1_WIN") === (match.player1Id === userId);
    const bucket = match.diceWinnerId === userId ? stats.diceWon : stats.diceLost;
    bucket.played += 1;
    if (won) bucket.wins += 1;
  }
  return stats;
}

export type RatingPoint = { date: string; rating: number; delta: number; opponent: string; result: MatchResult };

/** Évolution de la cote : un point par match classé depuis `since` (début de saison). */
export async function getRatingHistory(userId: string, since?: Date): Promise<RatingPoint[]> {
  const changes = await prisma.ratingChange.findMany({
    where: { userId, ...(since && { createdAt: { gte: since } }) },
    orderBy: { createdAt: "asc" },
    select: {
      createdAt: true,
      ratingBefore: true,
      ratingAfter: true,
      match: { select: matchSelect },
    },
  });
  return changes.map((c) => {
    const summary = summarize(c.match, userId);
    return {
      date: c.createdAt.toISOString(),
      rating: Math.round(c.ratingAfter),
      delta: Math.round(c.ratingAfter) - Math.round(c.ratingBefore),
      opponent: summary.opponent.displayName,
      result: summary.result,
    };
  });
}

/** `DRAW` : partie nulle de Commander. */
export type MatchResult = "WIN" | "LOSS" | "DOUBLE_LOSS" | "DRAW" | "CANCELLED" | "DISPUTED";

const playerSelect = { select: { id: true, username: true, displayUsername: true } } as const;
const matchSelect = {
  id: true,
  status: true,
  outcome: true,
  score: true,
  conceded: true,
  cancelReason: true,
  diceWinnerId: true,
  createdAt: true,
  player1Id: true,
  player1: playerSelect,
  player2: playerSelect,
  game: true,
  winnerId: true,
  seats: { orderBy: { seat: "asc" }, select: { user: playerSelect } },
} as const;

type MatchRow = {
  id: string;
  status: string;
  outcome: string | null;
  score: string | null;
  conceded: boolean;
  cancelReason: string | null;
  diceWinnerId: string | null;
  createdAt: Date;
  player1Id: string;
  player1: { id: string; username: string | null; displayUsername: string | null };
  player2: { id: string; username: string | null; displayUsername: string | null };
  game: GameKind;
  winnerId: string | null;
  seats: { user: { id: string; username: string | null; displayUsername: string | null } }[];
};

const nameOf = (user: { username: string | null; displayUsername: string | null }) => ({
  username: user.username,
  displayName: user.displayUsername ?? user.username ?? "?",
});

function summarize(match: MatchRow, userId: string) {
  // Commander : vainqueur, partie nulle ou défaite ; adversaires = tous les autres joueurs de la partie.
  if (match.game === "MTG_COMMANDER") {
    const opponents = match.seats.filter((s) => s.user.id !== userId).map((s) => nameOf(s.user));
    const result: MatchResult =
      match.status === "CANCELLED"
        ? "CANCELLED"
        : match.status === "DISPUTED"
          ? "DISPUTED"
          : match.winnerId === null
            ? "DRAW"
            : match.winnerId === userId
              ? "WIN"
              : "LOSS";
    return { result, opponent: opponents[0] ?? { username: null, displayName: "?" }, opponents };
  }
  const isP1 = match.player1Id === userId;
  const opponent = nameOf(isP1 ? match.player2 : match.player1);
  let result: MatchResult;
  if (match.status === "CANCELLED") result = "CANCELLED";
  else if (match.status === "DISPUTED") result = "DISPUTED";
  else if (match.outcome === "DOUBLE_LOSS") result = "DOUBLE_LOSS";
  else result = (match.outcome === "P1_WIN") === isP1 ? "WIN" : "LOSS";
  return { result, opponent, opponents: [opponent] };
}

export type HistoryEntry = {
  id: string;
  date: string;
  result: MatchResult;
  game: GameKind;
  opponent: { username: string | null; displayName: string };
  /** Tous les adversaires (un seul en Yu-Gi-Oh!, jusqu'à trois en Commander). */
  opponents: { username: string | null; displayName: string }[];
  score: string | null;
  conceded: boolean;
  cancelReason: string | null;
  wonDice: boolean | null;
  ranked: boolean;
  ratingDelta: number | null;
};

/** Historique des matchs terminés, annulés ou en litige (du plus récent au plus ancien). */
export async function getMatchHistory(userId: string, page: number) {
  const where = {
    status: { in: ["COMPLETED", "CANCELLED", "DISPUTED"] as ("COMPLETED" | "CANCELLED" | "DISPUTED")[] },
    seats: { some: { userId } },
  };
  const [total, matches] = await Promise.all([
    prisma.match.count({ where }),
    prisma.match.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * HISTORY_PAGE_SIZE,
      take: HISTORY_PAGE_SIZE,
      select: { ...matchSelect, ranked: true, ratingChanges: { where: { userId }, select: { ratingBefore: true, ratingAfter: true } } },
    }),
  ]);

  return {
    total,
    pages: Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE)),
    entries: matches.map((m): HistoryEntry => {
      const { result, opponent, opponents } = summarize(m, userId);
      const change = m.ratingChanges[0];
      return {
        id: m.id,
        date: m.createdAt.toISOString(),
        result,
        game: m.game,
        opponent,
        opponents,
        score: m.score,
        conceded: m.conceded,
        cancelReason: m.cancelReason,
        wonDice: m.diceWinnerId ? m.diceWinnerId === userId : null,
        ranked: m.ranked,
        ratingDelta: change ? Math.round(change.ratingAfter) - Math.round(change.ratingBefore) : null,
      };
    }),
  };
}

/** Lit un numéro de page depuis les paramètres d'URL (1 par défaut). */
export function parsePage(value: string | string[] | undefined) {
  const page = Number.parseInt(Array.isArray(value) ? value[0] : (value ?? "1"), 10);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

export function parseTier(value: string | string[] | undefined): TierName | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return TIERS.some((t) => t.name === raw) ? (raw as TierName) : null;
}

/**
 * Profil privé : statistiques, courbe et historique visibles seulement du joueur, de ses amis et des admins.
 * Le pseudo, la photo, la cote et le rang restent publics (ils figurent de toute façon au classement).
 */
export async function canViewDetails(profile: { id: string; profilePrivate: boolean }, viewer: { id: string; role?: string | null } | null) {
  if (!profile.profilePrivate) return true;
  if (!viewer) return false;
  if (viewer.id === profile.id || viewer.role === "admin") return true;
  const friendship = await prisma.friendship.count({
    where: {
      status: "ACCEPTED",
      OR: [
        { requesterId: viewer.id, addresseeId: profile.id },
        { requesterId: profile.id, addresseeId: viewer.id },
      ],
    },
  });
  return friendship > 0;
}

/** Parties de Commander terminées (avec vainqueur ou nulles) et victoires d'un joueur. */
export async function getCommanderStats(userId: string) {
  const where = { game: "MTG_COMMANDER" as const, status: "COMPLETED" as const, seats: { some: { userId } } };
  const [played, wins] = await Promise.all([
    prisma.match.count({ where }),
    prisma.match.count({ where: { ...where, winnerId: userId } }),
  ]);
  return { played, wins };
}
