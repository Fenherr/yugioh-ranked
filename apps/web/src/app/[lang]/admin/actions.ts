"use server";

import { prisma } from "@ygo/db";
import { BUILTIN_FORBIDDEN_WORDS, type DuelFormatId, findForbiddenWord, isDuelFormat, normalizeWord } from "@ygo/shared";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { activeMatchIdsOf } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { cancelMatch, disconnectUser, type Resolution, resolveCommanderMatch, resolveMatch } from "@/lib/realtime-admin";
import { removeAvatar } from "@/lib/avatars";
import { endSeason, openRankedMatches, wipeRanked } from "@/lib/seasons";
import { requireAdmin } from "@/lib/session";
import { RESET_SEASON_CONFIRMATION, WIPE_RANKED_CONFIRMATION } from "@/lib/site";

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

/** Commander : litige tranché en faveur d'un joueur, en partie nulle (`null`) ou par une annulation. */
export async function resolveCommanderAction(matchId: string, decision: string | null): Promise<ActionResult> {
  const admin = await requireAdmin();
  const result = await resolveCommanderMatch(matchId, decision === "CANCEL" ? "CANCEL" : { winnerId: decision }, admin.id);
  if (!result.ok) return failure(result.error);
  refresh();
  return { ok: true, message: decision === "CANCEL" ? "Partie annulée." : "Décision enregistrée." };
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
  if (target.role === "moderator") return { ok: false, message: "Un modérateur arbitre déjà : retirez d'abord son rôle de modérateur." };
  await prisma.user.update({ where: { id: userId }, data: { role: judge ? "judge" : "user" } });
  refresh();
  return { ok: true, message: judge ? "Rôle de judge attribué." : "Rôle de judge retiré." };
}

/** Donne ou retire le rôle de modérateur (réservé à l'admin). Retiré : le compte redevient simple joueur. */
export async function setModeratorRoleAction(userId: string, moderator: boolean): Promise<ActionResult> {
  await requireAdmin();
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!target) return { ok: false, message: "Joueur introuvable." };
  if (target.role === "admin") return { ok: false, message: "Un administrateur a déjà tous les droits." };
  await prisma.user.update({ where: { id: userId }, data: { role: moderator ? "moderator" : "user" } });
  refresh();
  return { ok: true, message: moderator ? "Rôle de modérateur attribué." : "Rôle de modérateur retiré." };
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
export async function resetSeasonAction(format: DuelFormatId, confirmation: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!isDuelFormat(format)) return { ok: false, message: "Format inconnu." };
  if (confirmation.trim().toUpperCase() !== RESET_SEASON_CONFIRMATION) {
    return { ok: false, message: `Tapez « ${RESET_SEASON_CONFIRMATION} » pour confirmer.` };
  }
  const open = await openRankedMatches(format);
  const disputes = open.filter((m) => m.status === "DISPUTED").length;
  if (disputes > 0) {
    return { ok: false, message: `Tranchez d'abord ${disputes > 1 ? `les ${disputes} litiges` : "le litige"} en cours.` };
  }
  for (const match of open) {
    const result = await cancelMatch(match.id, admin.id);
    if (!result.ok && result.error !== "WRONG_STATUS") return failure(result.error);
  }
  const next = await endSeason(format);
  refresh();
  return { ok: true, message: `Saison ${next - 1} terminée : la saison ${next} commence.` };
}

// ─── Mots interdits dans les pseudos ─────────────────────────────────

export async function addForbiddenWordAction(raw: string): Promise<ActionResult> {
  await requireAdmin();
  // Stocké lisible (minuscules, sans accents) ; comparé sous sa forme normalisée.
  const word = String(raw ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .slice(0, 40);
  const key = normalizeWord(word);
  if (key.length < 3) return { ok: false, message: "Mot trop court (3 lettres au moins, hors chiffres et symboles)." };
  if (BUILTIN_FORBIDDEN_WORDS.some((w) => normalizeWord(w) === key)) {
    return { ok: false, message: "Ce mot fait déjà partie de la liste intégrée." };
  }
  const existing = await prisma.forbiddenWord.findMany({ select: { word: true } });
  if (existing.some((w) => normalizeWord(w.word) === key)) return { ok: false, message: "Ce mot est déjà dans la liste." };
  await prisma.forbiddenWord.create({ data: { word } });
  refresh();
  return { ok: true, message: `« ${word} » est désormais interdit dans les pseudos.` };
}

export async function removeForbiddenWordAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  await prisma.forbiddenWord.deleteMany({ where: { id } });
  refresh();
  return { ok: true, message: "Mot retiré de la liste." };
}

/** Mot interdit trouvé dans un pseudo (null s'il est accepté). */
export async function testUsernameAction(username: string): Promise<string | null> {
  await requireAdmin();
  const extra = await prisma.forbiddenWord.findMany({ select: { word: true } });
  return findForbiddenWord(String(username ?? ""), extra.map((w) => w.word));
}

/**
 * Effacement total du classement (irréversible) : matchs classés, saisons, cotes. Les matchs classés en
 * cours, litiges compris, sont d'abord annulés pour arrêter proprement minuteurs et salles.
 */
export async function wipeRankedAction(format: DuelFormatId, confirmation: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!isDuelFormat(format)) return { ok: false, message: "Format inconnu." };
  if (confirmation.trim().toUpperCase() !== WIPE_RANKED_CONFIRMATION) {
    return { ok: false, message: `Tapez « ${WIPE_RANKED_CONFIRMATION} » pour confirmer.` };
  }
  for (const match of await openRankedMatches(format)) {
    const result = await cancelMatch(match.id, admin.id);
    if (!result.ok && result.error !== "WRONG_STATUS") return failure(result.error);
  }
  await wipeRanked(format);
  refresh();
  return { ok: true, message: "Classement entièrement effacé : la saison 1 recommence." };
}

/** Retire la photo de profil d'un joueur (photo inappropriée). */
export async function removePlayerAvatarAction(userId: string): Promise<ActionResult> {
  await requireAdmin();
  await removeAvatar(userId);
  refresh();
  return { ok: true, message: "Photo de profil retirée." };
}
