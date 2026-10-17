import "server-only";

type InternalResult = { ok: true } | { ok: false; error: string };

/** Appel de l'API interne du serveur temps réel (actions d'administration). */
async function callInternal(path: string, body: object = {}): Promise<InternalResult> {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) return { ok: false, error: "INTERNAL_API_SECRET manquant" };
  try {
    const response = await fetch(`${process.env.REALTIME_INTERNAL_URL ?? "http://localhost:4000"}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-secret": secret },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    return (await response.json()) as InternalResult;
  } catch {
    return { ok: false, error: "Serveur temps réel injoignable" };
  }
}

export type Resolution = "P1_WIN" | "P2_WIN" | "DOUBLE_LOSS" | "CANCEL";

export const resolveMatch = (matchId: string, resolution: Resolution, adminId: string) =>
  callInternal(`/internal/matches/${encodeURIComponent(matchId)}/resolve`, { resolution, adminId });

/** Commander : litige tranché (vainqueur, `null` = partie nulle, ou annulation). */
export const resolveCommanderMatch = (matchId: string, decision: { winnerId: string | null } | "CANCEL", adminId: string) =>
  callInternal(
    `/internal/matches/${encodeURIComponent(matchId)}/resolve-commander`,
    decision === "CANCEL" ? { cancel: true, adminId } : { winnerId: decision.winnerId, adminId },
  );

export const cancelMatch = (matchId: string, adminId: string) =>
  callInternal(`/internal/matches/${encodeURIComponent(matchId)}/cancel`, { adminId });

/** Jeux arbitrés d'un judge modifiés : le serveur temps réel les applique à ses onglets ouverts. */
export const refreshJudgeGames = (userId: string) => callInternal(`/internal/users/${encodeURIComponent(userId)}/judge-games`);

export const disconnectUser = (userId: string) => callInternal(`/internal/users/${encodeURIComponent(userId)}/disconnect`);
