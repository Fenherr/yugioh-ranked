import "server-only";
import { prisma } from "@ygo/db";
import type { CommanderLive, LiveState } from "@ygo/shared";
import { connection } from "next/server";

const ACTIVE = ["READY_CHECK", "IN_PROGRESS", "RESULT_ENTRY", "AWAITING_CONFIRMATION"] as const;

const playerSelect = { select: { id: true, username: true, displayUsername: true } } as const;

export type AdminPlayer = { id: string; username: string | null; displayUsername: string | null };

export const playerName = (p: AdminPlayer) => p.displayUsername ?? p.username ?? "?";

const seatsInclude = { orderBy: { seat: "asc" }, select: { seat: true, user: playerSelect } } as const;

/** « A vs B » (Yu-Gi-Oh!) ou « A · B · C » (Commander), dans l'ordre des sièges. */
export const matchPlayersLabel = (match: { format: string; seats: { user: AdminPlayer }[] }) =>
  match.seats.map((s) => playerName(s.user)).join(match.format === "MTG_COMMANDER" ? " · " : " vs ");

export async function getAdminOverview() {
  await connection();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const matchInclude = { player1: playerSelect, player2: playerSelect, seats: seatsInclude } as const;

  const [disputes, active, players, matchesToday] = await Promise.all([
    prisma.match.findMany({ where: { status: "DISPUTED" }, include: matchInclude, orderBy: { updatedAt: "asc" } }),
    prisma.match.findMany({ where: { status: { in: [...ACTIVE] } }, include: matchInclude, orderBy: { createdAt: "desc" } }),
    prisma.user.count(),
    prisma.match.count({ where: { createdAt: { gte: startOfDay } } }),
  ]);
  return { disputes, active, players, matchesToday };
}

export type AdminMatch = NonNullable<Awaited<ReturnType<typeof getMatchForAdmin>>>;

/** Match complet avec son journal horodaté, pour arbitrer un litige. */
export async function getMatchForAdmin(id: string) {
  const match = await prisma.match.findUnique({
    where: { id },
    include: {
      player1: playerSelect,
      player2: playerSelect,
      seats: seatsInclude,
      events: { orderBy: { createdAt: "asc" } },
      chatMessages: {
        orderBy: { createdAt: "asc" },
        include: { author: { select: { username: true, displayUsername: true } } },
      },
      ratingChanges: { select: { userId: true, ratingBefore: true, ratingAfter: true } },
    },
  });
  if (!match) return null;

  // Noms des auteurs des événements (joueurs ou administrateurs).
  const authorIds = [...new Set(match.events.map((e) => e.userId).filter((id): id is string => Boolean(id)))];
  const authors = await prisma.user.findMany({
    where: { id: { in: authorIds } },
    select: { id: true, username: true, displayUsername: true, role: true },
  });
  return {
    ...match,
    live: match.format !== "MTG_COMMANDER" ? ((match.live as LiveState | null) ?? null) : null,
    commanderLive: match.format === "MTG_COMMANDER" ? ((match.live as CommanderLive | null) ?? null) : null,
    authors: Object.fromEntries(authors.map((a) => [a.id, { name: a.displayUsername ?? a.username ?? "?", admin: a.role === "admin" }])),
  };
}

export async function searchPlayers(query: string) {
  await connection(); // les statuts de suspension dépendent de l'heure
  const q = query.trim();
  return prisma.user.findMany({
    where: q
      ? {
          OR: [
            { username: { contains: q.toLowerCase() } },
            { email: { contains: q, mode: "insensitive" } },
            { name: { contains: q, mode: "insensitive" } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      username: true,
      displayUsername: true,
      email: true,
      role: true,
      banned: true,
      banReason: true,
      banExpires: true,
      ratings: { orderBy: { matchesPlayed: "desc" }, select: { format: true, rating: true, matchesPlayed: true } },
      image: true,
      createdAt: true,
    },
  });
}

export type AdminUser = Awaited<ReturnType<typeof searchPlayers>>[number];

/** Une suspension est active si elle n'a pas d'échéance ou si celle-ci n'est pas passée. */
export const isSuspended = (u: { banned: boolean | null; banExpires: Date | null }) =>
  Boolean(u.banned) && (!u.banExpires || u.banExpires > new Date());

export async function activeMatchIdsOf(userId: string) {
  const matches = await prisma.match.findMany({
    where: { status: { in: [...ACTIVE, "DISPUTED"] }, seats: { some: { userId } } },
    select: { id: true },
  });
  return matches.map((m) => m.id);
}
