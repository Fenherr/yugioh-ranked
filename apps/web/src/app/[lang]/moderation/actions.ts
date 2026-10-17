"use server";

import { prisma } from "@ygo/db";
import { canJudge, GAMES, type GameKind } from "@ygo/shared";
import { refreshJudgeGames } from "@/lib/realtime-admin";
import { requireModerator } from "@/lib/session";

/**
 * Jeux arbitrés par un judge (au moins un ; tous cochés = enregistré comme « tous »).
 * Réservé aux modérateurs et à l'admin : un judge ne choisit pas lui-même ses jeux.
 */
export async function setJudgeGamesAction(userId: string, games: GameKind[]): Promise<{ ok: boolean }> {
  await requireModerator();
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!target || !canJudge(target.role)) return { ok: false };
  const chosen = GAMES.filter((g) => games.includes(g));
  if (chosen.length === 0) return { ok: false };
  await prisma.user.update({ where: { id: userId }, data: { judgeGames: chosen.length === GAMES.length ? [] : chosen } });
  // Appliqué tout de suite aux onglets ouverts du judge (sinon à son prochain abonnement aux appels).
  await refreshJudgeGames(userId);
  return { ok: true };
}
