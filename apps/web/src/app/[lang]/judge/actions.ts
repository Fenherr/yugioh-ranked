"use server";

import { prisma } from "@ygo/db";
import { GAMES, type GameKind } from "@ygo/shared";
import { requireJudge } from "@/lib/session";

/** Jeux pour lesquels le judge reçoit les appels (au moins un ; tous cochés = enregistré comme « tous »). */
export async function setJudgeGamesAction(games: GameKind[]): Promise<{ ok: boolean }> {
  const user = await requireJudge();
  const chosen = GAMES.filter((g) => games.includes(g));
  if (chosen.length === 0) return { ok: false };
  await prisma.user.update({
    where: { id: user.id },
    data: { judgeGames: chosen.length === GAMES.length ? [] : chosen },
  });
  return { ok: true };
}
