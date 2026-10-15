"use server";

import { prisma } from "@ygo/db";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { activeMatchIdsOf } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { cancelMatch, disconnectUser, type Resolution, resolveMatch } from "@/lib/realtime-admin";
import { endSeason, openRankedMatches } from "@/lib/seasons";
import { requireAdmin } from "@/lib/session";
import { RESET_SEASON_CONFIRMATION } from "@/lib/site";

export type ActionResult = { ok: boolean; message: string };

const ERRORS: Record<string, string> = {
  WRONG_STATUS: "Ce match a changé d'état entre-temps : rechargez la page.",
  NOT_FOUND: "Match introuvable.",
  CONFLICT: "Action simultanée, réessayez.",
};

const failure = (error: string): ActionResult => ({ ok: false, message: ERRORS[error] ?? error });

// Chaque action revérifie le rôle admin : une Server Action est un point d'entrée public.

export async function resolveDisputeAction(matchId: string, resolution: Resolution): Promise<ActionResult> {
  const admin = await requireAdmin();
  const result = await resolveMatch(matchId, resolution, admin.id);
  if (!result.ok) return failure(result.error);
  refresh();
  return { ok: true, message: resolution === "CANCEL" ? "Match annulé." : "Décision enregistrée, cotes mises à jour." };
}

export async function cancelMatchAction(matchId: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  const result = await cancelMatch(matchId, admin.id);
  if (!result.ok) return failure(result.error);
  refresh();
  return { ok: true, message: "Match annulé." };
}

const DURATIONS: Record<string, number | undefined> = {
  "1d": 24 * 3600,
  "7d": 7 * 24 * 3600,
  "30d": 30 * 24 * 3600,
  permanent: undefined,
};

export async function banPlayerAction(userId: string, duration: string, reason: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!(duration in DURATIONS)) return { ok: false, message: "Durée invalide." };
  if (userId === admin.id) return { ok: false, message: "Vous ne pouvez pas vous suspendre vous-même." };
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!target) return { ok: false, message: "Joueur introuvable." };
  if (target.role === "admin") return { ok: false, message: "Un administrateur ne peut pas être suspendu." };

  // Better Auth enregistre la suspension et révoque toutes les sessions du joueur.
  await auth.api.banUser({
    body: { userId, banReason: reason.trim().slice(0, 200) || "Non précisé", banExpiresIn: DURATIONS[duration] },
    headers: await headers(),
  });
  // Ses matchs en cours sont annulés (sans impact sur les cotes) et il est déconnecté du temps réel.
  for (const matchId of await activeMatchIdsOf(userId)) await cancelMatch(matchId, admin.id);
  await disconnectUser(userId);

  refresh();
  return { ok: true, message: "Joueur suspendu." };
}

/** Donne ou retire le rôle de judge (les administrateurs le sont d'office). */
export async function setJudgeRoleAction(userId: string, judge: boolean): Promise<ActionResult> {
  await requireAdmin();
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!target) return { ok: false, message: "Joueur introuvable." };
  if (target.role === "admin") return { ok: false, message: "Un administrateur est déjà judge." };
  await prisma.user.update({ where: { id: userId }, data: { role: judge ? "judge" : "user" } });
  refresh();
  return { ok: true, message: judge ? "Rôle de judge attribué." : "Rôle de judge retiré." };
}

export async function unbanPlayerAction(userId: string): Promise<ActionResult> {
  await requireAdmin();
  await auth.api.unbanUser({ body: { userId }, headers: await headers() });
  refresh();
  return { ok: true, message: "Suspension levée." };
}

/**
 * Fin de saison : classement archivé, cotes et statistiques remises à zéro.
 * Les litiges classés doivent être tranchés avant ; les matchs classés en cours sont annulés.
 */
export async function resetSeasonAction(confirmation: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (confirmation.trim().toUpperCase() !== RESET_SEASON_CONFIRMATION) {
    return { ok: false, message: `Tapez « ${RESET_SEASON_CONFIRMATION} » pour confirmer.` };
  }
  const open = await openRankedMatches();
  const disputes = open.filter((m) => m.status === "DISPUTED").length;
  if (disputes > 0) {
    return { ok: false, message: `Tranchez d'abord ${disputes > 1 ? `les ${disputes} litiges` : "le litige"} en cours.` };
  }
  for (const match of open) {
    const result = await cancelMatch(match.id, admin.id);
    if (!result.ok && result.error !== "WRONG_STATUS") return failure(result.error);
  }
  const next = await endSeason();
  refresh();
  return { ok: true, message: `Saison ${next - 1} terminée : la saison ${next} commence.` };
}
