// Conversions entre une ligne `match` de Commander (avec ses sièges) et l'état utilisé par la machine pure.

import type { Prisma } from "@ygo/db";
import {
  type CommanderLive,
  type CommanderMatch,
  type CommanderPlayerCount,
  type CommanderState,
  type FormatId,
  initialCommanderLive,
} from "@ygo/shared";

import { displayedRating } from "./ratings.ts";

const userSelect = {
  id: true,
  username: true,
  displayUsername: true,
  image: true,
  ratings: { select: { format: true, rating: true } },
} as const;

export const matchInclude = {
  player1: { select: userSelect },
  player2: { select: userSelect },
  seats: { orderBy: { seat: "asc" }, select: { seat: true, ready: true, user: { select: userSelect } } },
  ratingChanges: { select: { userId: true, ratingBefore: true, ratingAfter: true } },
  judgeCalls: {
    where: { status: { in: ["OPEN", "TAKEN"] } },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { id: true, status: true, judgeId: true, judge: { select: { username: true, displayUsername: true } } },
  },
} satisfies Prisma.MatchInclude;

export type MatchRow = Prisma.MatchGetPayload<{ include: typeof matchInclude }>;

export function readCommanderLive(row: { live: unknown; playerCount: number }): CommanderLive {
  return (row.live as CommanderLive | null) ?? initialCommanderLive(row.playerCount);
}

export function toCommanderState(row: MatchRow): CommanderState {
  return {
    status: row.status,
    seats: row.seats.map((s) => ({ userId: s.user.id, ready: s.ready })),
    readyDeadline: row.readyDeadline,
    startedAt: row.startedAt,
    phaseDeadline: row.phaseDeadline,
    finishedAt: row.finishedAt,
    cancelReason: row.cancelReason,
    declaredById: row.declaredById,
    declaredWinnerId: row.declaredWinnerId,
    confirmedBy: row.confirmedBy,
    winnerId: row.winnerId,
    conceded: row.conceded,
  };
}

export function publicJudgeCall(row: MatchRow) {
  const call = row.judgeCalls[0];
  return call
    ? {
        id: call.id,
        status: call.status as "OPEN" | "TAKEN",
        judgeId: call.judgeId,
        judgeName: call.judge ? (call.judge.displayUsername ?? call.judge.username) : null,
      }
    : null;
}

/** Joueur tel qu'affiché dans la salle, avec sa cote dans le format du match. */
export function publicPlayer(user: MatchRow["player1"], ready: boolean, format: FormatId) {
  return {
    id: user.id,
    username: user.displayUsername ?? user.username ?? "?",
    image: user.image,
    rating: displayedRating(user.ratings, format),
    ready,
  };
}

export function toCommanderPublic(row: MatchRow): CommanderMatch {
  return {
    game: "MAGIC",
    format: "MTG_COMMANDER",
    id: row.id,
    status: row.status,
    ranked: false,
    playerCount: row.playerCount as CommanderPlayerCount,
    players: row.seats.map((s) => publicPlayer(s.user, s.ready, row.format)),
    readyDeadline: row.readyDeadline.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    phaseDeadline: row.phaseDeadline?.toISOString() ?? null,
    declaration: row.declaredById
      ? { byId: row.declaredById, winnerId: row.declaredWinnerId, confirmedBy: row.confirmedBy }
      : null,
    winnerId: row.winnerId,
    conceded: row.conceded,
    cancelReason: row.cancelReason,
    live: readCommanderLive(row),
    judgeCall: publicJudgeCall(row),
    serverNow: new Date().toISOString(),
  };
}
